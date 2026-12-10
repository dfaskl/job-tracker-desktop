package com.jobtracker.careerflow.database;

import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.HashSet;
import java.util.Locale;
import java.util.Properties;
import java.util.Set;
import java.util.UUID;

@Component
public class OfferWorkbenchService {
    private static final int MAX_OFFERS = 50;
    private static final int MAX_SELECTED = 4;
    private static final Set<String> DECISION_STATUSES = Set.of("considering", "accepted", "declined");

    private final Environment environment;
    private final ApplicationService applications;
    private final ObjectMapper mapper;

    public OfferWorkbenchService(Environment environment, ApplicationService applications, ObjectMapper mapper) {
        this.environment = environment;
        this.applications = applications;
        this.mapper = mapper;
    }

    public ObjectNode state(String email) throws Exception {
        try (Connection connection = open()) {
            Document document = read(connection, email, false);
            return pruneInactiveLinkedOffers(document.root(), normalizeState(workbench(document.root())));
        }
    }

    public ObjectNode save(String email, JsonNode input) throws Exception {
        if (input == null || !input.isObject()) {
            throw new OfferValidationException("Offer 对比数据格式不正确");
        }
        ObjectNode cleaned = cleanState(input);
        try (Connection connection = open()) {
            connection.setAutoCommit(false);
            try {
                Document document = read(connection, email, true);
                cleaned = pruneInactiveLinkedOffers(document.root(), cleaned);
                ObjectNode settings = document.root().path("settings") instanceof ObjectNode value
                    ? value
                    : document.root().putObject("settings");
                settings.set("offerWorkbench", cleaned);
                write(connection, document);
                connection.commit();
            } catch (Exception exception) {
                connection.rollback();
                throw exception;
            }
        }
        return cleaned;
    }

    public OfferMutation upsertOffer(String email, JsonNode patch, Boolean selected) throws Exception {
        if (patch == null || !patch.isObject()) {
            throw new OfferValidationException("Offer 数据格式不正确");
        }
        try (Connection connection = open()) {
            connection.setAutoCommit(false);
            try {
                Document document = read(connection, email, true);
                ObjectNode state = pruneInactiveLinkedOffers(document.root(), normalizeState(workbench(document.root())));
                ArrayNode offers = (ArrayNode) state.path("offers");
                ArrayNode selectedIds = (ArrayNode) state.path("selectedIds");

                String targetId = patch.path("id").asText("").trim();
                int existingIndex = -1;
                ObjectNode merged;
                if (!targetId.isEmpty()) {
                    for (int index = 0; index < offers.size(); index++) {
                        if (targetId.equals(offers.get(index).path("id").asText(""))) {
                            existingIndex = index;
                            break;
                        }
                    }
                    if (existingIndex < 0) {
                        throw new OfferNotFoundException("当前账户没有这条 Offer 记录");
                    }
                    merged = ((ObjectNode) offers.get(existingIndex)).deepCopy();
                } else {
                    if (offers.size() >= MAX_OFFERS) {
                        throw new OfferValidationException("最多保存 " + MAX_OFFERS + " 条 Offer 记录");
                    }
                    merged = mapper.createObjectNode();
                }

                for (var entry : patch.properties()) {
                    String key = entry.getKey();
                    if (key.equals("id") || key.equals("selected")) continue;
                    if (key.equals("scores") && entry.getValue().isObject()) {
                        ObjectNode scores = merged.path("scores") instanceof ObjectNode existingScores
                            ? existingScores : merged.putObject("scores");
                        for (var scoreEntry : entry.getValue().properties()) {
                            scores.set(scoreEntry.getKey(), scoreEntry.getValue().deepCopy());
                        }
                    } else {
                        merged.set(key, entry.getValue().deepCopy());
                    }
                }

                String applicationId = merged.path("applicationId").asText("").trim();
                if (!applicationId.isEmpty()) {
                    JsonNode linkedApp = findApplication(document.root(), applicationId);
                    if (linkedApp == null) {
                        throw new OfferValidationException("关联的投递记录不存在");
                    }
                    if ("已放弃".equals(linkedApp.path("status").asText("").trim())) {
                        throw new OfferValidationException("关联投递已标记为已放弃，不能录入 Offer 对比");
                    }
                    if (merged.path("company").asText("").trim().isEmpty()) {
                        merged.put("company", linkedApp.path("company").asText("").trim());
                    }
                    if (merged.path("position").asText("").trim().isEmpty()) {
                        merged.put("position", linkedApp.path("position").asText("").trim());
                    }
                    if (merged.path("city").asText("").trim().isEmpty()) {
                        merged.put("city", linkedApp.path("city").asText("").trim());
                    }
                }

                String now = Instant.now().toString();
                merged.put("updatedAt", now);

                Set<String> otherIds = new HashSet<>();
                for (int index = 0; index < offers.size(); index++) {
                    if (index != existingIndex) otherIds.add(offers.get(index).path("id").asText(""));
                }
                ObjectNode cleanedOffer = cleanOffer(merged, otherIds, now);
                String savedId = cleanedOffer.path("id").asText();
                if (existingIndex >= 0) {
                    offers.set(existingIndex, cleanedOffer);
                } else {
                    offers.add(cleanedOffer);
                }

                if (selected != null) {
                    boolean existsInSelected = false;
                    for (int index = selectedIds.size() - 1; index >= 0; index--) {
                        if (savedId.equals(selectedIds.get(index).asText(""))) {
                            existsInSelected = true;
                            if (!selected) selectedIds.remove(index);
                        }
                    }
                    if (selected && !existsInSelected && selectedIds.size() < MAX_SELECTED) {
                        selectedIds.add(savedId);
                    }
                }

                ObjectNode finalState = pruneInactiveLinkedOffers(document.root(), cleanState(state));
                ObjectNode settings = document.root().path("settings") instanceof ObjectNode value
                    ? value : document.root().putObject("settings");
                settings.set("offerWorkbench", finalState);
                write(connection, document);
                connection.commit();

                ObjectNode persistedOffer = cleanedOffer;
                for (JsonNode item : finalState.path("offers")) {
                    if (savedId.equals(item.path("id").asText("")) && item instanceof ObjectNode object) {
                        persistedOffer = object;
                        break;
                    }
                }
                return new OfferMutation(persistedOffer, finalState, existingIndex < 0);
            } catch (Exception exception) {
                connection.rollback();
                throw exception;
            }
        }
    }

    public OfferDeletion deleteOffer(String email, String offerId) throws Exception {
        String cleanId = offerId == null ? "" : offerId.trim();
        if (cleanId.isEmpty()) {
            throw new OfferValidationException("缺少 Offer ID");
        }
        try (Connection connection = open()) {
            connection.setAutoCommit(false);
            try {
                Document document = read(connection, email, true);
                ObjectNode state = pruneInactiveLinkedOffers(document.root(), normalizeState(workbench(document.root())));
                ArrayNode offers = (ArrayNode) state.path("offers");
                int targetIndex = -1;
                for (int index = 0; index < offers.size(); index++) {
                    if (cleanId.equals(offers.get(index).path("id").asText(""))) {
                        targetIndex = index;
                        break;
                    }
                }
                if (targetIndex < 0) {
                    throw new OfferNotFoundException("当前账户没有这条 Offer 记录");
                }
                ObjectNode removed = ((ObjectNode) offers.remove(targetIndex)).deepCopy();
                if (state.path("selectedIds") instanceof ArrayNode selectedIds) {
                    for (int index = selectedIds.size() - 1; index >= 0; index--) {
                        if (cleanId.equals(selectedIds.get(index).asText(""))) {
                            selectedIds.remove(index);
                        }
                    }
                }
                ObjectNode finalState = cleanState(state);
                ObjectNode settings = document.root().path("settings") instanceof ObjectNode value
                    ? value : document.root().putObject("settings");
                settings.set("offerWorkbench", finalState);
                write(connection, document);
                connection.commit();
                return new OfferDeletion(removed, finalState.path("offers").size());
            } catch (Exception exception) {
                connection.rollback();
                throw exception;
            }
        }
    }

    private JsonNode findApplication(ObjectNode root, String applicationId) {
        JsonNode apps = root.path("applications");
        if (!apps.isArray()) return null;
        for (JsonNode app : apps) {
            if (applicationId.equals(app.path("id").asText("").trim())) return app;
        }
        return null;
    }

    private ObjectNode pruneInactiveLinkedOffers(ObjectNode root, ObjectNode state) {
        if (!(state.path("offers") instanceof ArrayNode offers) || offers.isEmpty()) {
            return state;
        }
        Set<String> abandonedApplicationIds = new HashSet<>();
        Set<String> abandonedCompanies = new HashSet<>();
        Set<String> activeCompanies = new HashSet<>();
        JsonNode apps = root.path("applications");
        if (apps.isArray()) {
            for (JsonNode app : apps) {
                String appId = app.path("id").asText("").trim();
                String status = app.path("status").asText("").trim();
                String company = app.path("company").asText("").trim().toLowerCase(Locale.ROOT);
                if ("已放弃".equals(status)) {
                    if (!appId.isEmpty()) abandonedApplicationIds.add(appId);
                    if (!company.isEmpty()) abandonedCompanies.add(company);
                } else if (!company.isEmpty()) {
                    activeCompanies.add(company);
                }
            }
        }
        abandonedCompanies.removeAll(activeCompanies);
        Set<String> keptOfferIds = new HashSet<>();
        for (int index = offers.size() - 1; index >= 0; index--) {
            JsonNode offer = offers.get(index);
            String appId = offer.path("applicationId").asText("").trim();
            String company = offer.path("company").asText("").trim().toLowerCase(Locale.ROOT);
            boolean abandonedById = !appId.isEmpty() && abandonedApplicationIds.contains(appId);
            boolean abandonedUnlinked = appId.isEmpty() && !company.isEmpty() && abandonedCompanies.contains(company);
            if (abandonedById || abandonedUnlinked) {
                offers.remove(index);
            } else {
                keptOfferIds.add(offer.path("id").asText(""));
            }
        }
        if (state.path("selectedIds") instanceof ArrayNode selectedIds) {
            for (int index = selectedIds.size() - 1; index >= 0; index--) {
                if (!keptOfferIds.contains(selectedIds.get(index).asText(""))) {
                    selectedIds.remove(index);
                }
            }
        }
        return state;
    }

    private ObjectNode normalizeState(JsonNode raw) {
        if (raw == null || !raw.isObject()) {
            return defaultState();
        }
        try {
            return cleanState(raw);
        } catch (OfferValidationException ignored) {
            return defaultState();
        }
    }

    private ObjectNode defaultState() {
        ObjectNode root = mapper.createObjectNode();
        root.set("weights", defaultWeights());
        root.putArray("offers");
        root.putArray("selectedIds");
        return root;
    }

    private ObjectNode defaultWeights() {
        ObjectNode weights = mapper.createObjectNode();
        weights.put("compensation", 30);
        weights.put("growth", 25);
        weights.put("wlb", 20);
        weights.put("city", 15);
        weights.put("team", 10);
        return weights;
    }

    private ObjectNode cleanState(JsonNode input) {
        ObjectNode result = mapper.createObjectNode();
        result.set("weights", cleanWeights(input.path("weights")));

        ArrayNode offers = result.putArray("offers");
        Set<String> validIds = new HashSet<>();
        JsonNode rawOffers = input.path("offers");
        if (rawOffers.isArray()) {
            if (rawOffers.size() > MAX_OFFERS) {
                throw new OfferValidationException("最多保存 " + MAX_OFFERS + " 条 Offer 记录");
            }
            String now = Instant.now().toString();
            for (JsonNode entry : rawOffers) {
                if (!entry.isObject()) continue;
                ObjectNode offer = cleanOffer(entry, validIds, now);
                validIds.add(offer.path("id").asText());
                offers.add(offer);
            }
        }

        ArrayNode selectedIds = result.putArray("selectedIds");
        Set<String> seenSelected = new HashSet<>();
        JsonNode rawSelected = input.path("selectedIds");
        if (rawSelected.isArray()) {
            for (JsonNode item : rawSelected) {
                if (selectedIds.size() >= MAX_SELECTED) break;
                String id = item.asText("").trim();
                if (!id.isEmpty() && validIds.contains(id) && seenSelected.add(id)) {
                    selectedIds.add(id);
                }
            }
        }
        return result;
    }

    private ObjectNode cleanWeights(JsonNode raw) {
        if (raw == null || !raw.isObject()) return defaultWeights();
        int compensation = clampInt(raw.path("compensation"), 30, 0, 100);
        int growth = clampInt(raw.path("growth"), 25, 0, 100);
        int wlb = clampInt(raw.path("wlb"), 20, 0, 100);
        int city = clampInt(raw.path("city"), 15, 0, 100);
        int team = clampInt(raw.path("team"), 10, 0, 100);
        if (compensation + growth + wlb + city + team <= 0) {
            return defaultWeights();
        }
        ObjectNode weights = mapper.createObjectNode();
        weights.put("compensation", compensation);
        weights.put("growth", growth);
        weights.put("wlb", wlb);
        weights.put("city", city);
        weights.put("team", team);
        return weights;
    }

    private ObjectNode cleanOffer(JsonNode raw, Set<String> existingIds, String now) {
        String company = limit(raw.path("company").asText("").trim(), 120);
        if (company.isEmpty()) {
            throw new OfferValidationException("每条 Offer 必须填写公司名称");
        }
        String id = limit(raw.path("id").asText("").trim(), 64);
        if (id.isEmpty() || existingIds.contains(id)) {
            id = "offer-" + UUID.randomUUID().toString().substring(0, 12);
        }
        String deadline = raw.path("deadline").asText("").trim();
        if (!deadline.isEmpty()) {
            try {
                LocalDate.parse(deadline);
            } catch (DateTimeParseException exception) {
                throw new OfferValidationException("Offer 截止日期格式必须为 YYYY-MM-DD");
            }
        }
        String decisionStatus = raw.path("decisionStatus").asText("considering").trim();
        if (!DECISION_STATUSES.contains(decisionStatus)) {
            decisionStatus = "considering";
        }

        ObjectNode offer = mapper.createObjectNode();
        offer.put("id", id);
        offer.put("applicationId", limit(raw.path("applicationId").asText("").trim(), 64));
        offer.put("company", company);
        offer.put("position", limit(raw.path("position").asText("").trim(), 160));
        offer.put("city", limit(raw.path("city").asText("").trim(), 80));
        offer.put("baseMonthly", clampDouble(raw.path("baseMonthly"), 0, 0, 10_000_000));
        offer.put("months", clampDouble(raw.path("months"), 12, 1, 36));
        offer.put("bonusAnnual", clampDouble(raw.path("bonusAnnual"), 0, 0, 50_000_000));
        offer.put("signOnBonus", clampDouble(raw.path("signOnBonus"), 0, 0, 50_000_000));
        offer.put("signOnYears", clampInt(raw.path("signOnYears"), 1, 1, 10));
        offer.put("equityAnnual", clampDouble(raw.path("equityAnnual"), 0, 0, 50_000_000));
        offer.put("subsidyMonthly", clampDouble(raw.path("subsidyMonthly"), 0, 0, 500_000));
        offer.put("insuranceRate", clampDouble(raw.path("insuranceRate"), 22, 0, 45));
        offer.put("probationRate", clampInt(raw.path("probationRate"), 100, 50, 100));
        offer.put("workSchedule", limit(raw.path("workSchedule").asText("").trim(), 60));
        offer.put("deadline", deadline);
        offer.put("decisionStatus", decisionStatus);

        ObjectNode scores = offer.putObject("scores");
        JsonNode rawScores = raw.path("scores");
        scores.put("growth", clampInt(rawScores.path("growth"), 7, 1, 10));
        scores.put("wlb", clampInt(rawScores.path("wlb"), 7, 1, 10));
        scores.put("city", clampInt(rawScores.path("city"), 7, 1, 10));
        scores.put("team", clampInt(rawScores.path("team"), 7, 1, 10));

        offer.put("pros", limit(raw.path("pros").asText("").trim(), 1_000));
        offer.put("cons", limit(raw.path("cons").asText("").trim(), 1_000));
        offer.put("notes", limit(raw.path("notes").asText("").trim(), 2_000));
        String updatedAt = limit(raw.path("updatedAt").asText("").trim(), 40);
        offer.put("updatedAt", updatedAt.isEmpty() ? now : updatedAt);
        return offer;
    }

    private int clampInt(JsonNode node, int fallback, int min, int max) {
        if (node == null || node.isMissingNode() || node.isNull()) return fallback;
        double value = node.asDouble(Double.NaN);
        if (!Double.isFinite(value)) return fallback;
        int rounded = (int) Math.round(value);
        return Math.max(min, Math.min(max, rounded));
    }

    private double clampDouble(JsonNode node, double fallback, double min, double max) {
        if (node == null || node.isMissingNode() || node.isNull()) return fallback;
        double value = node.asDouble(Double.NaN);
        if (!Double.isFinite(value)) return fallback;
        double clamped = Math.max(min, Math.min(max, value));
        return Math.round(clamped * 100.0) / 100.0;
    }

    private String limit(String text, int maximum) {
        return text.length() <= maximum ? text : text.substring(0, maximum);
    }

    private JsonNode workbench(ObjectNode root) {
        return root.path("settings").path("offerWorkbench");
    }

    private Document read(Connection connection, String email, boolean lock) throws Exception {
        String sql = "SELECT u.id,d.data::text FROM users u JOIN user_data d ON d.user_id=u.id WHERE lower(u.email)=? AND u.disabled_at IS NULL"
            + (lock ? " FOR UPDATE OF d" : "");
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setString(1, email == null ? "" : email.trim().toLowerCase(Locale.ROOT));
            try (ResultSet result = statement.executeQuery()) {
                if (!result.next()) throw new OfferValidationException("找不到当前账号的业务数据");
                return new Document(result.getLong(1), (ObjectNode) mapper.readTree(result.getString(2)));
            }
        }
    }

    private void write(Connection connection, Document document) throws Exception {
        try (PreparedStatement statement = connection.prepareStatement("UPDATE user_data SET data=?::jsonb,updated_at=NOW() WHERE user_id=?")) {
            statement.setString(1, mapper.writeValueAsString(document.root()));
            statement.setLong(2, document.userId());
            statement.executeUpdate();
        }
    }

    private Connection open() throws Exception {
        if (!applications.status().enabled()) throw new OfferDisabledException("业务数据写入未开启");
        LegacyDatabaseUrl config = LegacyDatabaseUrl.parse(com.jobtracker.careerflow.config.AppEnvironment.databaseUrl(environment));
        Properties properties = new Properties();
        if (config.username() != null) properties.setProperty("user", config.username());
        if (config.password() != null) properties.setProperty("password", config.password());
        properties.setProperty("ApplicationName", "careerflow-offer-workbench");
        return PooledConnections.open(config, properties);
    }

    private record Document(long userId, ObjectNode root) {}
    public record OfferMutation(ObjectNode offer, ObjectNode state, boolean created) {}
    public record OfferDeletion(ObjectNode removed, int remainingTotal) {}
    public static class OfferValidationException extends RuntimeException { public OfferValidationException(String message) { super(message); } }
    public static class OfferNotFoundException extends RuntimeException { public OfferNotFoundException(String message) { super(message); } }
    public static class OfferDisabledException extends RuntimeException { public OfferDisabledException(String message) { super(message); } }
}
