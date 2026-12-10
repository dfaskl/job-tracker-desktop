package com.jobtracker.careerflow.database;

import com.jobtracker.careerflow.application.ApplicationDocumentMutator;
import com.jobtracker.careerflow.compat.LegacyPasswordVerifier;
import com.jobtracker.careerflow.config.DatabaseSchemaInitializer;
import com.jobtracker.careerflow.database.OfferWorkbenchService.OfferValidationException;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class OfferWorkbenchServiceTest {
    private OfferWorkbenchService createService(String email) throws Exception {
        Path directory = Path.of("target", "offer-workbench-tests").toAbsolutePath();
        Files.createDirectories(directory);
        String jdbc = "jdbc:sqlite:" + directory.resolve(UUID.randomUUID() + ".db");
        MockEnvironment environment = new MockEnvironment()
            .withProperty("APP_DATABASE_URL", jdbc)
            .withProperty("ALLOW_REGISTRATION", "true");
        new DatabaseSchemaInitializer(environment).run(null);
        ObjectMapper mapper = new ObjectMapper();
        ApplicationService applications = new ApplicationService(environment, mapper, new ApplicationDocumentMutator(mapper));
        new AccountService(environment, applications, new LegacyPasswordVerifier())
            .register(email, "correct-horse-battery", "");
        return new OfferWorkbenchService(environment, applications, mapper);
    }

    @Test
    void returnsDefaultWorkbenchWhenNotYetConfigured() throws Exception {
        OfferWorkbenchService service = createService("fresh-offer@example.com");
        JsonNode state = service.state("fresh-offer@example.com");

        assertThat(state.path("offers").size()).isZero();
        assertThat(state.path("selectedIds").size()).isZero();
        assertThat(state.path("weights").path("compensation").asInt()).isEqualTo(30);
        assertThat(state.path("weights").path("growth").asInt()).isEqualTo(25);
    }

    @Test
    void savesAndSanitizesOffersWeightsAndSelection() throws Exception {
        OfferWorkbenchService service = createService("save-offer@example.com");
        ObjectMapper mapper = new ObjectMapper();
        JsonNode payload = mapper.readTree("""
            {
              "weights": { "compensation": 40, "growth": 25, "wlb": 15, "city": 10, "team": 10 },
              "offers": [
                {
                  "id": "offer-a",
                  "applicationId": "app-1",
                  "company": "星河科技",
                  "position": "前端开发工程师",
                  "city": "上海",
                  "baseMonthly": 25000,
                  "months": 15,
                  "signOnBonus": 30000,
                  "signOnYears": 2,
                  "equityAnnual": 40000,
                  "subsidyMonthly": 1500,
                  "insuranceRate": 22.5,
                  "probationRate": 100,
                  "workSchedule": "965",
                  "deadline": "2026-12-20",
                  "decisionStatus": "considering",
                  "scores": { "growth": 9, "wlb": 8, "city": 9, "team": 8 },
                  "pros": "技术栈新，导师很强",
                  "cons": "通勤 40 分钟"
                }
              ],
              "selectedIds": ["offer-a", "non-existent", "offer-a"]
            }
            """);

        JsonNode saved = service.save("save-offer@example.com", payload);
        assertThat(saved.path("offers").size()).isEqualTo(1);
        assertThat(saved.path("offers").get(0).path("company").asText()).isEqualTo("星河科技");
        assertThat(saved.path("offers").get(0).path("baseMonthly").asDouble()).isEqualTo(25000.0);
        assertThat(saved.path("selectedIds").size()).isEqualTo(1);
        assertThat(saved.path("selectedIds").get(0).asText()).isEqualTo("offer-a");

        JsonNode reloaded = service.state("save-offer@example.com");
        assertThat(reloaded.path("offers").get(0).path("workSchedule").asText()).isEqualTo("965");
        assertThat(reloaded.path("weights").path("compensation").asInt()).isEqualTo(40);
    }

    @Test
    void rejectsMissingCompanyOrInvalidDeadline() throws Exception {
        OfferWorkbenchService service = createService("invalid-offer@example.com");
        ObjectMapper mapper = new ObjectMapper();

        JsonNode missingCompany = mapper.readTree("""
            {"offers":[{"company":"   ","baseMonthly":20000}]}
            """);
        assertThatThrownBy(() -> service.save("invalid-offer@example.com", missingCompany))
            .isInstanceOf(OfferValidationException.class)
            .hasMessageContaining("公司名称");

        JsonNode invalidDate = mapper.readTree("""
            {"offers":[{"company":"蓝海数据","deadline":"2026/12/20"}]}
            """);
        assertThatThrownBy(() -> service.save("invalid-offer@example.com", invalidDate))
            .isInstanceOf(OfferValidationException.class)
            .hasMessageContaining("YYYY-MM-DD");
    }

    @Test
    void removesOffersWhenLinkedApplicationIsAbandoned() throws Exception {
        Path directory = Path.of("target", "offer-workbench-tests").toAbsolutePath();
        Files.createDirectories(directory);
        String jdbc = "jdbc:sqlite:" + directory.resolve(UUID.randomUUID() + ".db");
        MockEnvironment environment = new MockEnvironment()
            .withProperty("APP_DATABASE_URL", jdbc)
            .withProperty("ALLOW_REGISTRATION", "true");
        new DatabaseSchemaInitializer(environment).run(null);
        ObjectMapper mapper = new ObjectMapper();
        ApplicationService applications = new ApplicationService(environment, mapper, new ApplicationDocumentMutator(mapper));
        String email = "abandon-offer@example.com";
        new AccountService(environment, applications, new LegacyPasswordVerifier())
            .register(email, "correct-horse-battery", "");
        OfferWorkbenchService service = new OfferWorkbenchService(environment, applications, mapper);

        var createdApp = applications.create(email, new ApplicationDocumentMutator.ApplicationInput(
            "华勤集团", "应用软件开发工程师", "东莞", "官网", "2026-11-16", "Offer", "已通过", ""
        ), null).application();

        JsonNode payload = mapper.readTree("""
            {
              "offers": [
                {"id": "offer-huaqin", "applicationId": "%s", "company": "华勤集团", "position": "应用软件开发工程师", "baseMonthly": 20000, "months": 14},
                {"id": "offer-keep", "applicationId": "", "company": "星河科技", "position": "后端开发", "baseMonthly": 26000, "months": 15}
              ],
              "selectedIds": ["offer-huaqin", "offer-keep"]
            }
            """.formatted(createdApp.id()));
        service.save(email, payload);
        assertThat(service.state(email).path("offers").size()).isEqualTo(2);

        applications.update(email, createdApp.id(), new ApplicationDocumentMutator.ApplicationInput(
            "华勤集团", "应用软件开发工程师", "东莞", "官网", "2026-11-16", "已结束", "已放弃", ""
        ), createdApp.updatedAt());

        JsonNode afterAbandon = service.state(email);
        assertThat(afterAbandon.path("offers").size()).isEqualTo(1);
        assertThat(afterAbandon.path("offers").get(0).path("id").asText()).isEqualTo("offer-keep");
        assertThat(afterAbandon.path("selectedIds").size()).isEqualTo(1);
        assertThat(afterAbandon.path("selectedIds").get(0).asText()).isEqualTo("offer-keep");
    }

    @Test
    void upsertsPartiallyAndDeletesSingleOffer() throws Exception {
        OfferWorkbenchService service = createService("upsert-offer@example.com");
        ObjectMapper mapper = new ObjectMapper();

        var created = service.upsertOffer("upsert-offer@example.com", mapper.readTree("""
            {"company":"星云科技","position":"后端开发","city":"北京","baseMonthly":28000,"months":15,"scores":{"growth":9}}
            """), true);
        assertThat(created.created()).isTrue();
        String offerId = created.offer().path("id").asText();
        assertThat(created.state().path("selectedIds").toString()).contains(offerId);

        var updated = service.upsertOffer("upsert-offer@example.com", mapper.readTree("""
            {"id":"%s","bonusAnnual":30000,"scores":{"wlb":8}}
            """.formatted(offerId)), null);
        assertThat(updated.created()).isFalse();
        assertThat(updated.offer().path("baseMonthly").asDouble()).isEqualTo(28000.0);
        assertThat(updated.offer().path("bonusAnnual").asDouble()).isEqualTo(30000.0);
        assertThat(updated.offer().path("scores").path("growth").asInt()).isEqualTo(9);
        assertThat(updated.offer().path("scores").path("wlb").asInt()).isEqualTo(8);

        var deleted = service.deleteOffer("upsert-offer@example.com", offerId);
        assertThat(deleted.remainingTotal()).isZero();
        assertThat(service.state("upsert-offer@example.com").path("selectedIds").size()).isZero();
    }
}
