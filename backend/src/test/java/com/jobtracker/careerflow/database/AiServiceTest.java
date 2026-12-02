package com.jobtracker.careerflow.database;

import com.jobtracker.careerflow.ai.AiEndpointPolicy;
import com.jobtracker.careerflow.application.ApplicationDocumentMutator;
import com.jobtracker.careerflow.compat.LegacySecretCrypto;
import com.jobtracker.careerflow.compat.LegacySecretCryptoWriter;
import com.jobtracker.careerflow.compat.LegacyPasswordVerifier;
import com.jobtracker.careerflow.config.DatabaseSchemaInitializer;
import org.junit.jupiter.api.Test;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.mock.env.MockEnvironment;
import tools.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AiServiceTest {
    @Test
    void revealsOnlyTheOwnersSavedKeyAndStopsAfterClearingIt() throws Exception {
        Path directory = Path.of("target", "ai-key-tests").toAbsolutePath();
        Files.createDirectories(directory);
        MockEnvironment environment = new MockEnvironment()
            .withProperty("APP_DATABASE_URL", "jdbc:sqlite:" + directory.resolve(UUID.randomUUID() + ".db"))
            .withProperty("ALLOW_REGISTRATION", "true")
            .withProperty("POC_ENCRYPTION_KEY", "0123456789abcdef0123456789abcdef");
        new DatabaseSchemaInitializer(environment).run(null);
        ObjectMapper mapper = new ObjectMapper();
        ApplicationService applications = new ApplicationService(
            environment, mapper, new ApplicationDocumentMutator(mapper)
        );
        AccountService accounts = new AccountService(environment, applications, new LegacyPasswordVerifier());
        accounts.register("owner@example.com", "correct-horse-battery", "");
        accounts.register("other@example.com", "correct-horse-battery", "");
        ApplicationService sandbox = mock(ApplicationService.class);
        when(sandbox.status()).thenReturn(new ApplicationService.SandboxStatus(true, true, true, "已开启"));
        AiService service = service(environment, sandbox);

        service.saveConfig("owner@example.com", "https://api.deepseek.com", "deepseek-chat", "private-key-1234", false);

        assertThat(service.revealApiKey("owner@example.com")).isEqualTo("private-key-1234");
        assertThat(service.config("owner@example.com").lastFour()).isEqualTo("1234");
        assertThatThrownBy(() -> service.revealApiKey("other@example.com"))
            .isInstanceOf(AiService.AiValidationException.class);

        service.saveConfig("owner@example.com", "https://api.deepseek.com", "deepseek-chat", "", true);
        assertThatThrownBy(() -> service.revealApiKey("owner@example.com"))
            .isInstanceOf(AiService.AiValidationException.class);
    }

    @Test
    void keepsExternalCallsDisabledWithoutEveryExplicitGate() {
        MockEnvironment environment = new MockEnvironment()
            .withProperty("POC_ENCRYPTION_KEY", "0123456789abcdef0123456789abcdef")
            .withProperty("POC_AI_CALLS_ENABLED", "true");
        ApplicationService sandbox = mock(ApplicationService.class);
        when(sandbox.status()).thenReturn(new ApplicationService.SandboxStatus(
            false, false, false, "未开启"
        ));

        var status = service(environment, sandbox).status();

        assertThat(status.callsEnabled()).isFalse();
        assertThat(status.sandboxEnabled()).isFalse();
    }

    @Test
    void parsesJsonInsideTheCommonMarkdownEnvelope() throws Exception {
        ApplicationService sandbox = mock(ApplicationService.class);
        when(sandbox.status()).thenReturn(new ApplicationService.SandboxStatus(
            true, true, true, "已开启"
        ));
        AiService service = service(new MockEnvironment(), sandbox);

        var parsed = service.parseModelJson("```json\n{\"company\":\"Example\",\"summary\":\"\"}\n```");

        assertThat(parsed.path("company").asText()).isEqualTo("Example");
    }

    @Test
    void sanitizesDailyQuoteFields() throws Exception {
        ApplicationService sandbox = mock(ApplicationService.class);
        when(sandbox.status()).thenReturn(new ApplicationService.SandboxStatus(true, true, true, "已开启"));
        AiService service = service(new MockEnvironment(), sandbox);

        var quote = service.dailyQuote(new ObjectMapper().readTree(
            "{\"quote\":\"慢一点\\n也没关系\",\"author\":\"朋友\"}"
        ));

        assertThat(quote.quote()).isEqualTo("慢一点 也没关系");
        assertThat(quote.author()).isEqualTo("朋友");
    }
    @Test
    void sanitizesScheduleAdviceFields() throws Exception {
        ApplicationService sandbox = mock(ApplicationService.class);
        when(sandbox.status()).thenReturn(new ApplicationService.SandboxStatus(true, true, true, "已开启"));
        AiService service = service(new MockEnvironment(), sandbox);

        var advice = service.scheduleAdviceResult(new ObjectMapper().readTree(
            "{\"summary\":\"先完成笔试\\n再参加面试\",\"plans\":[\"09:00-10:00 甲公司笔试\"],\"conflicts\":[\"两项安排重叠\"]}"
        ));

        assertThat(advice.path("summary").asText()).isEqualTo("先完成笔试 再参加面试");
        assertThat(advice.path("plans").get(0).asText()).isEqualTo("09:00-10:00 甲公司笔试");
        assertThat(advice.path("conflicts").get(0).asText()).isEqualTo("两项安排重叠");
    }
    @Test
    void preservesSpecificRecognizedScheduleTitle() throws Exception {
        ApplicationService sandbox = mock(ApplicationService.class);
        when(sandbox.status()).thenReturn(new ApplicationService.SandboxStatus(true, true, true, "已开启"));
        AiService service = service(new MockEnvironment(), sandbox);

        var result = service.recognition(new ObjectMapper().readTree(
            "{\"noticeType\":\"笔试\",\"scheduleTitle\":\"新石器2027届AICoding后端工程类考试（二）\"}"
        ));

        assertThat(result.noticeType()).isEqualTo("笔试");
        assertThat(result.scheduleTitle()).isEqualTo("新石器2027届AICoding后端工程类考试（二）");
        var unnamed = service.recognition(new ObjectMapper().readTree(
            "{\"noticeType\":\"笔试\",\"scheduleTitle\":\"  \"}"
        ));
        assertThat(unnamed.scheduleTitle()).isEqualTo("笔试");
    }
    @Test
    void otherOfferDiscussionCannotCarryAnAcceptedOfferSuggestion() throws Exception {
        ApplicationService sandbox = mock(ApplicationService.class);
        AiService service = service(new MockEnvironment(), sandbox);
        var result = service.recognition(new ObjectMapper().readTree(
            "{\"noticeType\":\"其他\",\"scheduleTitle\":\"电话Offer沟通\",\"suggestedStage\":\"Offer\",\"suggestedStatus\":\"已通过\"}"
        ));
        assertThat(result.noticeType()).isEqualTo("其他");
        assertThat(result.scheduleTitle()).isEqualTo("电话Offer沟通");
        assertThat(result.suggestedStage()).isEqualTo("已投递");
        assertThat(result.suggestedStatus()).isEqualTo("等待结果");
        var offer = service.recognition(new ObjectMapper().readTree(
            "{\"noticeType\":\"Offer\",\"scheduleTitle\":\"正式录用\",\"suggestedStage\":\"Offer\",\"suggestedStatus\":\"已通过\"}"
        ));
        assertThat(offer.suggestedStage()).isEqualTo("Offer");
        assertThat(offer.suggestedStatus()).isEqualTo("已通过");
    }
    @Test
    void buildsJsonModeRequestWithExampleAndRetryFeedback() {
        ApplicationService sandbox = mock(ApplicationService.class);
        when(sandbox.status()).thenReturn(new ApplicationService.SandboxStatus(true, true, true, "已开启"));
        AiService service = service(new MockEnvironment(), sandbox);

        var request = service.recognitionRequestBody(
            "deepseek-chat", "这是一封 AI 面试通知", "2026-10-02 10:30",
            "JSON 缺少字符串字段 position", "{\"company\":\"示例科技\"}"
        );

        assertThat(request.path("response_format").path("type").asText()).isEqualTo("json_object");
        assertThat(request.path("max_tokens").asInt()).isEqualTo(1_000);
        assertThat(request.path("messages").get(0).path("content").asText())
            .contains("输出示例", "AI 面试", "统一归类为测评", "岗位不匹配", "账号、用户名、密码", "不要把这些内容放进 location",
                "不要把结束通知识别为未来日程", "严格区分绝对截止时间和相对期限", "绝不能减一天或提前", "收到通知后 N 小时/天/工作日内完成")
            .containsPattern("(?:不得|不要)推断安排时间");
        assertThat(request.path("messages")).hasSize(4);
        assertThat(request.path("messages").get(2).path("role").asText()).isEqualTo("assistant");
        assertThat(request.path("messages").get(3).path("content").asText())
            .contains("上一次识别失败", "JSON 缺少字符串字段 position");
    }

    @Test
    void retriesThreeTimesAndFeedsTheFailureReasonBack() throws Exception {
        ApplicationService sandbox = mock(ApplicationService.class);
        when(sandbox.status()).thenReturn(new ApplicationService.SandboxStatus(true, true, true, "已开启"));
        AiService service = service(new MockEnvironment(), sandbox);
        AtomicInteger calls = new AtomicInteger();
        List<String> reasons = new ArrayList<>();
        List<String> previousOutputs = new ArrayList<>();
        String valid = """
            {"company":"示例科技","position":"Java开发工程师","noticeType":"面试","scheduleTitle":"技术复试","suggestedStage":"面试","suggestedStatus":"等待结果","startsAt":"2026-10-08 14:30","endsAt":"","location":"","summary":""}
            """;

        var result = service.recognizeWithRetries("真人面试通知", (reason, previousOutput) -> {
            reasons.add(reason);
            previousOutputs.add(previousOutput);
            return calls.incrementAndGet() < 4 ? "{\"company\":\"示例科技\"}" : valid;
        });

        assertThat(calls.get()).isEqualTo(4);
        assertThat(reasons.get(0)).isEmpty();
        assertThat(reasons.subList(1, 4)).allMatch(reason -> reason.contains("JSON 缺少字符串字段"));
        assertThat(previousOutputs.get(1)).contains("示例科技");
        assertThat(result.noticeType()).isEqualTo("面试");
        assertThat(result.scheduleTitle()).isEqualTo("技术复试");
        assertThat(result.notes()).isEmpty();
    }

    @Test
    void doesNotRetryPermanentAiHttpErrors() {
        ApplicationService sandbox = mock(ApplicationService.class);
        when(sandbox.status()).thenReturn(new ApplicationService.SandboxStatus(true, true, true, "已开启"));
        AiService service = service(new MockEnvironment(), sandbox);
        AtomicInteger calls = new AtomicInteger();

        assertThatThrownBy(() -> service.recognizeWithRetries("招聘通知", (reason, previousOutput) -> {
            calls.incrementAndGet();
            throw new AiService.AiResponseException("AI 请求失败（401）");
        })).hasMessage("AI 请求失败（401）");

        assertThat(calls.get()).isEqualTo(1);
    }

    @Test
    void disablesDeepSeekThinkingForMailRecognitionAndExplainsEmptyResponses() throws Exception {
        ApplicationService sandbox = mock(ApplicationService.class);
        when(sandbox.status()).thenReturn(new ApplicationService.SandboxStatus(true, true, true, "已开启"));
        AiService service = service(new MockEnvironment(), sandbox);
        var request = service.recognitionRequestBody("deepseek-chat", "招聘通知", "2026-10-19 10:00", "", "");
        service.prepareRecognitionRequest(request, URI.create("https://api.deepseek.com/chat/completions"));
        assertThat(request.path("thinking").path("type").asText()).isEqualTo("disabled");

        assertThatThrownBy(() -> service.parseRecognitionResponse(new ObjectMapper().readTree(
            "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":\"\",\"reasoning_content\":\"分析中\"}}]}")))
            .isInstanceOf(AiService.AiResponseException.class).hasMessageContaining("只返回了推理内容");
        assertThatThrownBy(() -> service.parseRecognitionResponse(new ObjectMapper().readTree(
            "{\"choices\":[{\"finish_reason\":\"length\",\"message\":{\"content\":\"\"}}]}")))
            .isInstanceOf(AiService.AiResponseException.class).hasMessageContaining("截断");
        assertThat(service.parseRecognitionResponse(new ObjectMapper().readTree(
            "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":[{\"type\":\"text\",\"text\":\"{\\\"company\\\":\\\"甲\\\"}\"}]}}]}")))
            .isEqualTo("{\"company\":\"甲\"}");
    }

    @Test
    void forcesAiInterviewIntoAssessmentStage() throws Exception {
        ApplicationService sandbox = mock(ApplicationService.class);
        when(sandbox.status()).thenReturn(new ApplicationService.SandboxStatus(true, true, true, "已开启"));
        AiService service = service(new MockEnvironment(), sandbox);
        var modelResult = new ObjectMapper().readTree(
            "{\"noticeType\":\"面试\",\"scheduleTitle\":\"AI 面试\",\"suggestedStage\":\"面试\",\"suggestedStatus\":\"等待结果\"}"
        );

        var result = service.recognition(modelResult, "请在 48 小时内完成 AI 面试");

        assertThat(result.noticeType()).isEqualTo("测评");
        assertThat(result.scheduleTitle()).isEqualTo("AI 面试");
        assertThat(result.suggestedStage()).isEqualTo("测评");
    }
    private AiService service(MockEnvironment environment, ApplicationService sandbox) {
        ObjectMapper mapper = new ObjectMapper();
        LegacySecretCrypto crypto = new LegacySecretCrypto();
        return new AiService(
            environment,
            sandbox,
            crypto,
            new LegacySecretCryptoWriter(crypto),
            new AiEndpointPolicy(environment),
            mapper
        );
    }

    @Test
    void disablesDeepSeekThinkingForInterviewSummaryAndExplainsTruncatedResponses() throws Exception {
        ApplicationService sandbox = mock(ApplicationService.class);
        when(sandbox.status()).thenReturn(new ApplicationService.SandboxStatus(true, true, true, "已开启"));
        AiService service = service(new MockEnvironment(), sandbox);
        ObjectMapper mapper = new ObjectMapper();
        var request = service.reviewSummaryRequestBody("", mapper.createArrayNode(), mapper.createObjectNode());
        service.prepareInterviewAnalysisRequest(request, URI.create("https://api.deepseek.com/chat/completions"), "deepseek-v4-flash");
        assertThat(request.path("thinking").path("type").asText()).isEqualTo("disabled");
        assertThat(request.path("response_format").path("type").asText()).isEqualTo("json_object");
        var otherProvider = service.reviewSummaryRequestBody("", mapper.createArrayNode(), mapper.createObjectNode());
        service.prepareInterviewAnalysisRequest(otherProvider, URI.create("https://api.openai.com/v1/chat/completions"), "test-model");
        assertThat(otherProvider.has("thinking")).isFalse();
        assertThatThrownBy(() -> service.parseInterviewAnalysisResponse(mapper.readTree(
            "{\"choices\":[{\"finish_reason\":\"length\",\"message\":{\"content\":\"\"}}]}")))
            .isInstanceOf(AiService.AiResponseException.class).hasMessageContaining("截断");
        assertThat(service.parseInterviewAnalysisResponse(mapper.readTree(
            "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":\"{\\\"topics\\\":[]}\"}}]}"))
            .path("topics").isArray()).isTrue();
    }

    @Test
    void requestsBroadInterviewTopicsWithQuestionFrequency() {
        ApplicationService sandbox = mock(ApplicationService.class);
        when(sandbox.status()).thenReturn(new ApplicationService.SandboxStatus(true, true, true, "已开启"));
        AiService service = service(new MockEnvironment(), sandbox);
        var request = service.reviewSummaryRequestBody("", new ObjectMapper().createArrayNode(), new ObjectMapper().createObjectNode());
        String instruction = request.path("messages").get(0).path("content").asText();
        assertThat(instruction).contains("宽泛主题", "knowledge", "project", "other", "全部不同原始问题", "不得只选代表题",
            "深入学习材料和高质量示范解法", "大胆展开", "不必拘泥于简历中明确写出的事实", "400–700 个汉字",
            "端到端步骤", "失败处理", "完整、深入、可用于学习复习的参考解法",
            "先判断每个问题的考察价值", "低优先级的工具/环境/背景确认归为 other", "低优先级问题仍保留在 other",
            "孤立的工具/软件/语言/运行环境确认", "不要因为问题只出现一次就认定它不重要", "80–180 字",
            "每一段实习和每个项目各自成为独立类别", "resumeRef", "kind 只能为 project、knowledge 或 other");
        assertThat(request.path("max_tokens").asInt()).isEqualTo(16_000);
        var resumeRequest = service.reviewSummaryRequestBody("", new ObjectMapper().createArrayNode(),
            new ObjectMapper().readTree("{\"internships\":[{\"company\":\"甲公司\",\"role\":\"实习生\"}],\"projects\":[{\"name\":\"项目甲\"}]}"));
        String input = resumeRequest.path("messages").get(1).path("content").asText();
        assertThat(input).contains("internship-1", "project-1");
    }

    @Test
    void sanitizesOfferRecognitionFieldsAndPreservesNullsForOmittedNumbers() throws Exception {
        ApplicationService sandbox = mock(ApplicationService.class);
        when(sandbox.status()).thenReturn(new ApplicationService.SandboxStatus(true, true, true, "已开启"));
        AiService service = service(new MockEnvironment(), sandbox);
        ObjectMapper mapper = new ObjectMapper();

        var parsed = service.offerRecognition(mapper.readTree("""
            {
              "company": " 星河科技 ",
              "position": "前端开发工程师",
              "city": "上海",
              "baseMonthly": "26000",
              "months": 15,
              "bonusAnnual": null,
              "signOnBonus": 30000,
              "signOnYears": 2,
              "equityAnnual": 40000,
              "subsidyMonthly": 1500,
              "insuranceRate": null,
              "probationRate": 80,
              "workSchedule": "10-8-5",
              "deadline": "2026-12-10",
              "pros": "全额公积金与餐补",
              "cons": "试用期八折",
              "notes": "请于 12 月 10 日前确认",
              "warnings": ["年终奖与绩效挂钩"]
            }
            """));

        assertThat(parsed.path("company").asText()).isEqualTo("星河科技");
        assertThat(parsed.path("baseMonthly").asDouble()).isEqualTo(26000.0);
        assertThat(parsed.path("months").asDouble()).isEqualTo(15.0);
        assertThat(parsed.path("bonusAnnual").isNull()).isTrue();
        assertThat(parsed.path("insuranceRate").isNull()).isTrue();
        assertThat(parsed.path("signOnBonus").asDouble()).isEqualTo(30000.0);
        assertThat(parsed.path("signOnYears").asInt()).isEqualTo(2);
        assertThat(parsed.path("probationRate").asInt()).isEqualTo(80);
        assertThat(parsed.path("deadline").asText()).isEqualTo("2026-12-10");
        assertThat(parsed.path("warnings").get(0).asText()).isEqualTo("年终奖与绩效挂钩");

        var badDate = service.offerRecognition(mapper.readTree("{\"deadline\":\"2026/12/10\",\"probationRate\":10}"));
        assertThat(badDate.path("deadline").asText()).isEmpty();
        assertThat(badDate.path("probationRate").asInt()).isEqualTo(50);
    }
}
