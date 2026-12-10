package com.jobtracker.careerflow.web;

import com.jobtracker.careerflow.application.ApplicationDocumentMutator;
import com.jobtracker.careerflow.compat.LegacyPasswordVerifier;
import com.jobtracker.careerflow.compat.LegacySecretCrypto;
import com.jobtracker.careerflow.compat.LegacySecretCryptoWriter;
import com.jobtracker.careerflow.config.DatabaseSchemaInitializer;
import com.jobtracker.careerflow.database.*;
import com.jobtracker.careerflow.event.EventDocumentMutator;
import com.jobtracker.careerflow.mcp.McpTokenStore;
import com.jobtracker.careerflow.mcp.McpTools;
import com.jobtracker.careerflow.web.AuthController;
import com.jobtracker.careerflow.web.McpController;
import com.jobtracker.careerflow.web.McpTokenController;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.web.MockHttpServletRequest;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class McpIntegrationTest {
    private static final String OWNER = "mcp-owner@example.com", OTHER = "mcp-other@example.com";
    private static final List<String> FULL = List.of("applications:read", "applications:write", "events:read", "events:write");
    private static final List<String> ALL_SCOPES = List.of(
        "applications:read", "applications:write", "events:read", "events:write", "mails:read", "mails:write"
    );

    @Test
    void issuesHashedAccountBoundTokensAndEnforcesRevocationExpiryAndDisabledAccounts() throws Exception {
        Fixture f = fixture();
        var issued = f.tokens.create(OWNER, "我的 Codex", 90, List.of("events:write"));
        assertThat(issued.metadata().scopes()).containsExactlyInAnyOrder("events:read", "events:write");
        assertThat(issued.token()).startsWith("cflow_mcp_").hasSize(53);
        assertThat(f.tokens.authenticate(issued.token())).isPresent();
        assertThat(f.mapper.writeValueAsString(f.tokens.list(OWNER))).doesNotContain(issued.token(), "token_hash");
        assertThat(f.tokens.list(OTHER)).isEmpty();
        assertThat(f.tokens.revoke(OTHER, issued.metadata().id())).isFalse();
        try (var connection = DriverManager.getConnection(f.url); var select = connection.prepareStatement("SELECT token_hash FROM mcp_tokens WHERE id=?")) {
            select.setString(1, issued.metadata().id());
            try (var row = select.executeQuery()) { row.next(); assertThat(row.getString(1)).hasSize(64).doesNotContain(issued.token()); }
        }
        assertThat(f.tokens.revoke(OWNER, issued.metadata().id())).isTrue();
        assertThat(f.tokens.authenticate(issued.token())).isEmpty();
        var expired = f.tokens.create(OWNER, "expired", 1, List.of("events:read"));
        try (var connection = DriverManager.getConnection(f.url); var update = connection.prepareStatement("UPDATE mcp_tokens SET expires_at=1 WHERE id=?")) {
            update.setString(1, expired.metadata().id()); update.executeUpdate();
        }
        assertThat(f.tokens.authenticate(expired.token())).isEmpty();
        var disabled = f.tokens.create(OTHER, "disabled", 1, List.of("events:read"));
        try (var connection = DriverManager.getConnection(f.url); var update = connection.prepareStatement("UPDATE users SET disabled_at=1 WHERE lower(email)=?")) {
            update.setString(1, OTHER); update.executeUpdate();
        }
        assertThat(f.tokens.authenticate(disabled.token())).isEmpty();
        assertThatThrownBy(() -> f.tokens.create(OWNER, "invalid", 366, FULL)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> f.tokens.create(OWNER, "invalid", 30, List.of("admin"))).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void negotiatesProtocolRequiresBearerAndRejectsUnsafeRequestsAndHiddenWrites() throws Exception {
        Fixture f = fixture();
        String secret = f.tokens.create(OWNER, "reader", 30, List.of("applications:read")).token();
        var initialize = rpc(f, secret, "initialize", f.mapper.readTree("{\"protocolVersion\":\"2025-06-18\",\"capabilities\":{},\"clientInfo\":{\"name\":\"test\",\"version\":\"1\"}}"));
        assertThat(json(initialize).path("result").path("protocolVersion").asText()).isEqualTo("2025-06-18");
        assertThat(json(initialize).path("result").path("capabilities").path("tools").isObject()).isTrue();
        assertThat(rpc(f, "", "ping", f.mapper.createObjectNode()).getStatusCode().value()).isEqualTo(401);
        var hostile = request(secret, "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}");
        hostile.addHeader("Origin", "http://evil.example");
        assertThat(f.controller.handle(hostile).getStatusCode().value()).isEqualTo(403);
        var get = request(secret, ""); get.setMethod("GET");
        assertThat(f.controller.handle(get).getStatusCode().value()).isEqualTo(405);
        var unsupported = request(secret, "{}"); unsupported.addHeader("MCP-Protocol-Version", "not-supported");
        assertThat(f.controller.handle(unsupported).getStatusCode().value()).isEqualTo(400);
        assertThat(f.controller.handle(request(secret, "{\"jsonrpc\":\"2.0\",\"method\":\"notifications/initialized\"}")).getStatusCode().value()).isEqualTo(202);
        assertThat(json(f.controller.handle(request(secret, "{\"jsonrpc\":\"2.0\",\"method\":\"tools/call\",\"params\":{\"name\":\"create_application\"}}"))).path("error").path("code").asInt()).isEqualTo(-32600);
        String tools = json(rpc(f, secret, "tools/list", f.mapper.createObjectNode())).toString();
        assertThat(tools).contains("search_applications", "get_application").doesNotContain("create_application", "list_events");
        var denied = call(f, secret, "create_application", "{\"company\":\"X\",\"position\":\"Y\"}");
        assertThat(denied.path("isError").asBoolean()).isTrue();
        assertThat(denied.path("structuredContent").path("code").asText()).isEqualTo("permission_denied");
        assertThat(f.applications.findApplications(OWNER).total()).isZero();
    }

    @Test
    void writesThroughBusinessServicesWithoutCrossAccountOrCrossRecordChanges() throws Exception {
        Fixture f = fixture();
        String secret = f.tokens.create(OWNER, "writer", 90, FULL).token();
        var other = f.applications.create(OTHER, new ApplicationDocumentMutator.ApplicationInput("私有公司", "私有岗位", "", "官网", "2026-10-29", "已投递", "等待结果", "其他账户备注"), null).application();
        JsonNode created = data(call(f, secret, "create_application", "{\"company\":\"测试公司\",\"position\":\"后端工程师\",\"notes\":\"岗位备注\"}"));
        String appId = created.path("id").asText();
        assertThat(appId).isNotBlank();
        var appUpdate = f.mapper.createObjectNode().put("id", appId).put("expectedUpdatedAt", created.path("updatedAt").asText()).put("city", "上海");
        JsonNode appChanged = data(call(f, secret, "update_application", appUpdate.toString()));
        assertThat(appChanged.path("company").asText()).isEqualTo("测试公司");
        assertThat(appChanged.path("position").asText()).isEqualTo("后端工程师");
        assertThat(appChanged.path("notes").asText()).isEqualTo("岗位备注");
        var foreign = call(f, secret, "get_application", "{\"id\":\"" + other.id() + "\"}");
        assertThat(foreign.path("structuredContent").path("code").asText()).isEqualTo("not_found");
        var foreignUpdate = f.mapper.createObjectNode().put("id", other.id()).put("expectedUpdatedAt", other.updatedAt()).put("notes", "不可写入");
        assertThat(call(f, secret, "update_application", foreignUpdate.toString()).path("structuredContent").path("code").asText()).isEqualTo("not_found");
        var otherEvent = f.events.create(OTHER, new EventDocumentMutator.EventInput(other.id(), "面试", "私有日程", "2026-11-03 10:00", "", "", "私有备注")).event();
        foreignUpdate.put("id", otherEvent.id()).put("expectedUpdatedAt", otherEvent.updatedAt());
        assertThat(call(f, secret, "update_event", foreignUpdate.toString()).path("structuredContent").path("code").asText()).isEqualTo("not_found");
        var invalid = call(f, secret, "search_applications", "{\"email\":\"" + OTHER + "\"}");
        assertThat(invalid.path("isError").asBoolean()).isTrue();
        JsonNode visible = data(call(f, secret, "search_applications", "{}"));
        assertThat(visible.path("total").asInt()).isEqualTo(1);
        assertThat(visible.toString()).doesNotContain("私有公司", "其他账户备注");
        JsonNode event1 = data(call(f, secret, "create_event", "{\"applicationId\":\""+appId+"\",\"type\":\"面试\",\"title\":\"一面\",\"startsAt\":\"2026-11-01 15:00\",\"notes\":\"第一场备注\"}"));
        JsonNode event2 = data(call(f, secret, "create_event", "{\"applicationId\":\""+appId+"\",\"type\":\"笔试\",\"title\":\"笔试\",\"startsAt\":\"2026-10-29 09:00\",\"endsAt\":\"2026-11-02 12:00\",\"notes\":\"第二场备注\"}"));
        var completion = f.mapper.createObjectNode().put("id", event1.path("id").asText())
            .put("expectedUpdatedAt", event1.path("updatedAt").asText()).put("action", "complete");
        event1 = data(call(f, secret, "resolve_event", completion.toString()));
        var updateArgs = f.mapper.createObjectNode().put("id", event1.path("id").asText()).put("expectedUpdatedAt", event1.path("updatedAt").asText())
            .put("notes", "仅修改第一场").put("interviewQuestions", "谈谈线程池");
        JsonNode changed = data(call(f, secret, "update_event", updateArgs.toString()));
        assertThat(changed.path("notes").asText()).isEqualTo("仅修改第一场");
        assertThat(data(call(f, secret, "get_application", "{\"id\":\""+appId+"\"}")).path("notes").asText()).isEqualTo("岗位备注");
        assertThat(data(call(f, secret, "get_event", "{\"id\":\""+event2.path("id").asText()+"\"}")).path("notes").asText()).isEqualTo("第二场备注");
        updateArgs.put("expectedUpdatedAt", "stale");
        assertThat(call(f, secret, "update_event", updateArgs.toString()).path("structuredContent").path("code").asText()).isEqualTo("conflict");
        JsonNode ordered = data(call(f, secret, "list_events", "{\"status\":\"all\"}"));
        assertThat(ordered.path("items").get(0).path("id").asText()).isEqualTo(event1.path("id").asText());
        assertThat(ordered.toString()).doesNotContain("仅修改第一场", "谈谈线程池");
        var resolution = f.mapper.createObjectNode().put("id", changed.path("id").asText()).put("expectedUpdatedAt", changed.path("updatedAt").asText()).put("action", "restore");
        JsonNode restored = data(call(f, secret, "resolve_event", resolution.toString()));
        assertThat(restored.path("completed").asBoolean()).isFalse();
        var notesOnly = f.mapper.createObjectNode().put("id", restored.path("id").asText())
            .put("expectedUpdatedAt", restored.path("updatedAt").asText()).put("notes", "恢复后只改备注");
        assertThat(data(call(f, secret, "update_event", notesOnly.toString())).path("interviewQuestions").asText()).isEqualTo("谈谈线程池");
        assertThat(f.applications.findApplications(OTHER).applications().getFirst().notes()).isEqualTo("其他账户备注");
        assertThat(f.events.findEvents(OTHER).events().getFirst().notes()).isEqualTo("私有备注");
        assertThat(f.tokens.audit(OWNER)).anyMatch(entry -> entry.tool().equals("update_event") && entry.outcome().equals("success"));
        assertThat(f.mapper.writeValueAsString(f.tokens.audit(OWNER))).doesNotContain(secret, "谈谈线程池", "仅修改第一场");
    }

    @Test
    void managesTokensOnlyWithBrowserSessionAndValidOrigin() throws Exception {
        Fixture f = fixture();
        AuthController auth = mock(AuthController.class);
        when(auth.authenticatedUser("owner-session")).thenReturn(Optional.of(f.accounts.findByEmail(OWNER).orElseThrow()));
        when(auth.authenticatedUser("other-session")).thenReturn(Optional.of(f.accounts.findByEmail(OTHER).orElseThrow()));
        McpTokenController controller = new McpTokenController(auth, f.tokens);
        var created = controller.create("owner-session", new McpTokenController.CreateRequest("Codex", 30, FULL), request("", ""));
        var issued = (McpTokenStore.IssuedToken) created.getBody();
        assertThat(issued).isNotNull();
        assertThat(f.mapper.writeValueAsString(controller.list("owner-session").getBody())).doesNotContain(issued.token());
        controller.revoke("other-session", issued.metadata().id(), request("", ""));
        assertThat(f.tokens.authenticate(issued.token())).isPresent();
        var hostile = request("", ""); hostile.addHeader("Origin", "http://evil.example");
        assertThat(controller.create("owner-session", new McpTokenController.CreateRequest("Bad", 30, FULL), hostile).getStatusCode().value()).isEqualTo(403);
        assertThat(controller.list("unknown").getStatusCode().value()).isEqualTo(401);
        controller.revoke("owner-session", issued.metadata().id(), request("", ""));
        assertThat(f.tokens.authenticate(issued.token())).isEmpty();
    }

    @Test
    void supportsOverviewFilteringInitialEventReviewsAdviceOffersAndSafeDeletions() throws Exception {
        Fixture f = fixture();
        String fullSecret = f.tokens.create(OWNER, "full", 90, FULL).token();
        String appOnlyWrite = f.tokens.create(OWNER, "app-write", 90, List.of("applications:write")).token();

        var deniedInitialEvent = call(f, appOnlyWrite, "create_application",
            "{\"company\":\"限制公司\",\"position\":\"开发\",\"initialEvent\":{\"type\":\"面试\",\"title\":\"一面\",\"startsAt\":\"2099-11-10 14:00\"}}");
        assertThat(deniedInitialEvent.path("isError").asBoolean()).isTrue();
        assertThat(deniedInitialEvent.path("structuredContent").path("code").asText()).isEqualTo("permission_denied");

        JsonNode withEvent = data(call(f, fullSecret, "create_application",
            "{\"company\":\"星河科技\",\"position\":\"Java 后端\",\"city\":\"北京\",\"channel\":\"内推\",\"appliedDate\":\"2026-12-01\","
                + "\"initialEvent\":{\"type\":\"面试\",\"title\":\"一面\",\"startsAt\":\"2099-12-15 14:00\",\"location\":\"腾讯会议\"}}"));
        String appId = withEvent.path("id").asText();
        assertThat(withEvent.path("stage").asText()).isEqualTo("面试");
        assertThat(withEvent.path("createdEvent").path("title").asText()).isEqualTo("一面");
        String eventId = withEvent.path("createdEvent").path("id").asText();
        assertThat(eventId).isNotBlank();

        JsonNode detailWithEvents = data(call(f, fullSecret, "get_application", "{\"id\":\"" + appId + "\"}"));
        assertThat(detailWithEvents.path("events")).hasSize(1);
        assertThat(detailWithEvents.path("events").get(0).path("id").asText()).isEqualTo(eventId);
        JsonNode detailAppOnly = data(call(f, appOnlyWrite, "get_application", "{\"id\":\"" + appId + "\"}"));
        assertThat(detailAppOnly.has("events")).isFalse();

        JsonNode secondApp = data(call(f, fullSecret, "create_application",
            "{\"company\":\"云帆数据\",\"position\":\"AI 工程\",\"city\":\"上海\",\"channel\":\"官网\",\"appliedDate\":\"2026-12-08\",\"stage\":\"Offer\",\"status\":\"已通过\"}"));
        String offerAppId = secondApp.path("id").asText();

        JsonNode filtered = data(call(f, fullSecret, "search_applications",
            "{\"city\":\"北京\",\"channel\":\"内推\",\"status\":\"等待结果\",\"appliedFrom\":\"2026-12-01\",\"appliedTo\":\"2026-12-05\",\"sortBy\":\"appliedDate\"}"));
        assertThat(filtered.path("total").asInt()).isEqualTo(1);
        assertThat(filtered.path("items").get(0).path("id").asText()).isEqualTo(appId);

        JsonNode conflictEvent = data(call(f, fullSecret, "create_event",
            "{\"applicationId\":\"" + appId + "\",\"type\":\"面试\",\"title\":\"加面\",\"startsAt\":\"2099-12-15 14:00\"}"));
        JsonNode advice = data(call(f, fullSecret, "get_schedule_advice", "{}"));
        assertThat(advice.path("pendingCount").asInt()).isEqualTo(2);
        assertThat(advice.path("conflicts")).isNotEmpty();

        JsonNode completed = data(call(f, fullSecret, "resolve_event",
            "{\"id\":\"" + eventId + "\",\"expectedUpdatedAt\":\"" + withEvent.path("createdEvent").path("updatedAt").asText() + "\",\"action\":\"complete\"}"));
        JsonNode reviewed = data(call(f, fullSecret, "update_event",
            "{\"id\":\"" + eventId + "\",\"expectedUpdatedAt\":\"" + completed.path("updatedAt").asText() + "\",\"interviewQuestions\":\"JVM 垃圾回收与锁升级\"}"));
        assertThat(reviewed.path("status").asText()).isEqualTo("completed");

        JsonNode eventsWithReview = data(call(f, fullSecret, "list_events", "{\"type\":\"面试\",\"hasInterviewReview\":true,\"sortOrder\":\"desc\"}"));
        assertThat(eventsWithReview.path("total").asInt()).isEqualTo(1);
        assertThat(eventsWithReview.path("items").get(0).path("hasInterviewReview").asBoolean()).isTrue();

        JsonNode reviews = data(call(f, fullSecret, "list_interview_reviews", "{\"query\":\"垃圾回收\"}"));
        assertThat(reviews.path("total").asInt()).isEqualTo(1);
        assertThat(reviews.path("items").get(0).path("interviewQuestions").asText()).contains("锁升级");

        f.interviews.saveResume(OWNER, f.mapper.readTree(
            "{\"education\":[{\"school\":\"测试大学\",\"major\":\"计算机\",\"period\":\"2023-2027\"}],"
                + "\"internships\":[],\"projects\":[{\"name\":\"分布式缓存\",\"description\":\"高并发缓存\",\"coreWork\":\"一致性哈希\"}]}"));
        JsonNode summary = data(call(f, fullSecret, "get_interview_summary", "{\"includeAnswers\":false}"));
        assertThat(summary.path("resume").path("projects").get(0).path("name").asText()).isEqualTo("分布式缓存");
        assertThat(summary.path("hasSummary").asBoolean()).isFalse();

        JsonNode wbBefore = data(call(f, fullSecret, "get_offer_workbench", "{}"));
        assertThat(wbBefore.path("unlinkedOfferApplications")).hasSize(1);
        assertThat(wbBefore.path("unlinkedOfferApplications").get(0).path("id").asText()).isEqualTo(offerAppId);

        JsonNode createdOffer = data(call(f, fullSecret, "upsert_offer",
            "{\"applicationId\":\"" + offerAppId + "\",\"baseMonthly\":25000,\"months\":15,\"signOnBonus\":30000,\"signOnYears\":1,\"scoreGrowth\":9,\"selected\":true}"));
        String offerId = createdOffer.path("id").asText();
        assertThat(createdOffer.path("created").asBoolean()).isTrue();
        assertThat(createdOffer.path("offer").path("company").asText()).isEqualTo("云帆数据");
        assertThat(createdOffer.path("offer").path("metrics").path("fixedAnnual").asLong()).isEqualTo(375000L);
        assertThat(createdOffer.path("offer").path("metrics").path("firstYearTotal").asLong()).isEqualTo(405000L);
        assertThat(createdOffer.path("selectedIds").toString()).contains(offerId);

        JsonNode updatedOffer = data(call(f, fullSecret, "upsert_offer",
            "{\"id\":\"" + offerId + "\",\"bonusAnnual\":20000,\"pros\":\"团队方向好\"}"));
        assertThat(updatedOffer.path("created").asBoolean()).isFalse();
        assertThat(updatedOffer.path("offer").path("baseMonthly").asDouble()).isEqualTo(25000.0);
        assertThat(updatedOffer.path("offer").path("pros").asText()).isEqualTo("团队方向好");

        JsonNode overview = data(call(f, fullSecret, "get_overview", "{\"staleDays\":7,\"upcomingDays\":30}"));
        assertThat(overview.path("timezone").asText()).isEqualTo("Asia/Shanghai");
        assertThat(overview.path("applications").path("total").asInt()).isEqualTo(2);
        assertThat(overview.path("applications").path("offerCount").asInt()).isEqualTo(1);
        assertThat(overview.path("applications").path("unlinkedOfferCount").asInt()).isZero();
        assertThat(overview.path("events").path("pendingCount").asInt()).isEqualTo(1);
        assertThat(overview.path("events").path("reviewCount").asInt()).isEqualTo(1);
        assertThat(overview.has("mail")).isFalse();

        JsonNode deletedOffer = data(call(f, fullSecret, "delete_offer", "{\"id\":\"" + offerId + "\"}"));
        assertThat(deletedOffer.path("deleted").asBoolean()).isTrue();
        assertThat(deletedOffer.path("remainingTotal").asInt()).isZero();

        assertThat(call(f, fullSecret, "delete_event",
            "{\"id\":\"" + conflictEvent.path("id").asText() + "\",\"expectedUpdatedAt\":\"stale\"}")
            .path("structuredContent").path("code").asText()).isEqualTo("conflict");
        JsonNode deletedEvent = data(call(f, fullSecret, "delete_event",
            "{\"id\":\"" + conflictEvent.path("id").asText() + "\",\"expectedUpdatedAt\":\"" + conflictEvent.path("updatedAt").asText() + "\"}"));
        assertThat(deletedEvent.path("deleted").asBoolean()).isTrue();

        JsonNode latestApp = data(call(f, fullSecret, "get_application", "{\"id\":\"" + appId + "\"}"));
        JsonNode deletedApp = data(call(f, fullSecret, "delete_application",
            "{\"id\":\"" + appId + "\",\"expectedUpdatedAt\":\"" + latestApp.path("updatedAt").asText() + "\"}"));
        assertThat(deletedApp.path("deleted").asBoolean()).isTrue();
        assertThat(deletedApp.path("remainingTotal").asInt()).isEqualTo(1);
    }

    @Test
    void enforcesMailScopesAndHandlesPendingMails() throws Exception {
        Fixture f = fixture();
        String noMailSecret = f.tokens.create(OWNER, "no-mail", 30, FULL).token();
        String mailSecret = f.tokens.create(OWNER, "with-mail", 30, List.of("mails:write")).token();
        assertThat(f.tokens.list(OWNER).stream().filter(t -> t.name().equals("with-mail")).findFirst().orElseThrow().scopes())
            .containsExactlyInAnyOrder("mails:read", "mails:write");

        assertThat(json(rpc(f, noMailSecret, "tools/list", f.mapper.createObjectNode())).toString())
            .doesNotContain("list_pending_mails", "mark_mail_processed");
        assertThat(call(f, noMailSecret, "list_pending_mails", "{}").path("structuredContent").path("code").asText())
            .isEqualTo("permission_denied");

        long ownerMailId;
        long otherMailId;
        try (var conn = DriverManager.getConnection(f.url)) {
            long ownerId = userId(conn, OWNER);
            long otherId = userId(conn, OTHER);
            long ownerAcc = insertMailAccount(conn, ownerId, "owner@qq.com");
            long otherAcc = insertMailAccount(conn, otherId, "other@qq.com");
            ownerMailId = insertMail(conn, ownerId, ownerAcc, 101, "hr@star.com", "星河科技面试邀请", "您好，邀请您参加 2026-12-18 15:00 一面。");
            otherMailId = insertMail(conn, otherId, otherAcc, 202, "hr@other.com", "他人的绝密邮件", "不应被看到");
        }

        JsonNode mailsList = data(call(f, mailSecret, "list_pending_mails", "{\"query\":\"面试邀请\"}"));
        assertThat(mailsList.path("pendingTotal").asInt()).isEqualTo(1);
        assertThat(mailsList.path("items")).hasSize(1);
        assertThat(mailsList.path("items").get(0).path("id").asLong()).isEqualTo(ownerMailId);
        assertThat(mailsList.path("items").get(0).has("body")).isFalse();
        assertThat(mailsList.toString()).doesNotContain("他人的绝密邮件");

        JsonNode fullMail = data(call(f, mailSecret, "list_pending_mails", "{\"id\":" + ownerMailId + "}"));
        assertThat(fullMail.path("items").get(0).path("body").asText()).contains("2026-12-18 15:00");

        assertThat(call(f, mailSecret, "mark_mail_processed", "{\"id\":" + otherMailId + "}")
            .path("structuredContent").path("code").asText()).isEqualTo("not_found");
        JsonNode processed = data(call(f, mailSecret, "mark_mail_processed", "{\"id\":" + ownerMailId + "}"));
        assertThat(processed.path("processed").asBoolean()).isTrue();
        assertThat(call(f, mailSecret, "mark_mail_processed", "{\"id\":" + ownerMailId + "}")
            .path("structuredContent").path("code").asText()).isEqualTo("not_found");
    }

    private long userId(java.sql.Connection conn, String email) throws Exception {
        try (var s = conn.prepareStatement("SELECT id FROM users WHERE lower(email)=?")) {
            s.setString(1, email);
            try (var r = s.executeQuery()) { r.next(); return r.getLong(1); }
        }
    }

    private long insertMailAccount(java.sql.Connection conn, long userId, String email) throws Exception {
        try (var s = conn.prepareStatement(
            "INSERT INTO mail_accounts(user_id,email,provider,encrypted_password,encryption_iv,auth_tag,initialized) VALUES(?,?,'qq',X'01',X'01',X'01',1)",
            java.sql.Statement.RETURN_GENERATED_KEYS)) {
            s.setLong(1, userId); s.setString(2, email); s.executeUpdate();
            try (var keys = s.getGeneratedKeys()) { keys.next(); return keys.getLong(1); }
        }
    }

    private long insertMail(java.sql.Connection conn, long userId, long accountId, long uid, String sender, String subject, String body) throws Exception {
        try (var s = conn.prepareStatement(
            "INSERT INTO collected_mails(user_id,account_id,message_uid,sender,subject,body,received_at) VALUES(?,?,?,?,?,?,CURRENT_TIMESTAMP)",
            java.sql.Statement.RETURN_GENERATED_KEYS)) {
            s.setLong(1, userId); s.setLong(2, accountId); s.setLong(3, uid);
            s.setString(4, sender); s.setString(5, subject); s.setString(6, body); s.executeUpdate();
            try (var keys = s.getGeneratedKeys()) { keys.next(); return keys.getLong(1); }
        }
    }

    private JsonNode call(Fixture f, String secret, String name, String args) throws Exception {
        var params = f.mapper.createObjectNode().put("name", name); params.set("arguments", f.mapper.readTree(args));
        return json(rpc(f, secret, "tools/call", params)).path("result");
    }
    private JsonNode data(JsonNode result) { assertThat(result.path("isError").asBoolean()).as(result.toString()).isFalse(); return result.path("structuredContent"); }
    private ResponseEntity<?> rpc(Fixture f, String secret, String method, JsonNode params) throws Exception {
        var message = f.mapper.createObjectNode().put("jsonrpc", "2.0").put("id", 1).put("method", method); message.set("params", params);
        return f.controller.handle(request(secret, f.mapper.writeValueAsString(message)));
    }
    private JsonNode json(ResponseEntity<?> response) { assertThat(response.getStatusCode().value()).isEqualTo(200); return (JsonNode) response.getBody(); }
    private MockHttpServletRequest request(String secret, String json) {
        var request = new MockHttpServletRequest("POST", "/mcp");
        request.setScheme("http"); request.addHeader("Host", "localhost");
        request.setContentType("application/json"); request.addHeader("Accept", "application/json, text/event-stream");
        if (!secret.isEmpty()) request.addHeader("Authorization", "Bearer " + secret);
        request.setContent(json.getBytes(StandardCharsets.UTF_8));
        return request;
    }
    private Fixture fixture() throws Exception {
        Path directory = Path.of("target", "mcp-tests").toAbsolutePath(); Files.createDirectories(directory);
        String url = "jdbc:sqlite:" + directory.resolve(UUID.randomUUID() + ".db");
        var env = new MockEnvironment().withProperty("APP_DATABASE_URL", url).withProperty("ALLOW_REGISTRATION", "true");
        new DatabaseSchemaInitializer(env).run(null);
        var mapper = new ObjectMapper();
        var applications = new ApplicationService(env, mapper, new ApplicationDocumentMutator(mapper));
        var accounts = new AccountService(env, applications, new LegacyPasswordVerifier());
        accounts.register(OWNER, "mcp-owner-password", ""); accounts.register(OTHER, "mcp-other-password", "");
        var events = new EventService(env, applications, new EventDocumentMutator(mapper));
        var offers = new OfferWorkbenchService(env, applications, mapper);
        var interviews = new InterviewWorkbenchService(env, applications, mapper, null);
        var crypto = new LegacySecretCrypto();
        var mails = new MailInboxService(env, crypto, new LegacySecretCryptoWriter(crypto));
        var tokens = new McpTokenStore(env);
        var tools = new McpTools(applications, events, offers, interviews, mails, tokens, mapper);
        return new Fixture(url, mapper, applications, accounts, events, offers, interviews, mails, tokens, new McpController(tokens, tools, mapper));
    }
    private record Fixture(String url, ObjectMapper mapper, ApplicationService applications, AccountService accounts, EventService events,
                           OfferWorkbenchService offers, InterviewWorkbenchService interviews, MailInboxService mails,
                           McpTokenStore tokens, McpController controller) { }
}
