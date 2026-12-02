package com.jobtracker.careerflow.database;

import com.jobtracker.careerflow.config.AppEnvironment;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Properties;
import java.util.UUID;

@Component
public class BeadStorageService {
    public static final int MAX_IMAGE_BYTES = 5 * 1024 * 1024;
    public static final int MAX_IMAGES_PER_USER = 100;
    public static final long MAX_USER_IMAGE_BYTES = 150L * 1024 * 1024;
    public static final int MAX_PATTERNS_PER_USER = 100;
    public static final int MAX_PAYLOAD_BYTES = 2 * 1024 * 1024;
    public static final int MAX_THUMBNAIL_LENGTH = 180_000;
    private static final int MAX_NAME_LENGTH = 72;

    private final Environment environment;
    private final ObjectMapper mapper;

    public BeadStorageService(Environment environment, ObjectMapper mapper) {
        this.environment = environment;
        this.mapper = mapper;
    }

    public List<PatternSummary> listPatterns(long userId) throws Exception {
        DatabaseConnection db = open();
        try (Connection connection = db.connection();
             PreparedStatement statement = connection.prepareStatement(
                 "SELECT id,name,board_size,width,height,palette_id,total_beads,completed_beads," +
                 "thumbnail_data_url,source_image_id,created_at,updated_at " +
                 "FROM bead_patterns WHERE user_id=? ORDER BY updated_at DESC, created_at DESC"
             )) {
            statement.setLong(1, userId);
            List<PatternSummary> items = new ArrayList<>();
            try (ResultSet rows = statement.executeQuery()) {
                while (rows.next()) {
                    items.add(readPatternSummary(rows));
                }
            }
            return items;
        }
    }

    public PatternDetail getPattern(long userId, String patternId) throws Exception {
        String cleanId = cleanId(patternId, "图纸 ID 无效");
        DatabaseConnection db = open();
        try (Connection connection = db.connection();
             PreparedStatement statement = connection.prepareStatement(
                 "SELECT id,name,board_size,width,height,palette_id,total_beads,completed_beads," +
                 "thumbnail_data_url,source_image_id,payload,created_at,updated_at " +
                 "FROM bead_patterns WHERE id=? AND user_id=?"
             )) {
            statement.setString(1, cleanId);
            statement.setLong(2, userId);
            try (ResultSet rows = statement.executeQuery()) {
                if (!rows.next()) throw new BeadNotFoundException("未找到指定图纸");
                PatternSummary summary = readPatternSummary(rows);
                JsonNode payload = mapper.readTree(rows.getString("payload"));
                ImageSummary sourceImage = summary.sourceImageId() == null
                    ? null
                    : findImageSummary(connection, userId, summary.sourceImageId());
                return new PatternDetail(summary, payload, sourceImage);
            }
        }
    }

    public PatternSummary createPattern(long userId, PatternSaveInput input) throws Exception {
        ValidatedPattern clean = validatePattern(input);
        DatabaseConnection db = open();
        long now = Instant.now().toEpochMilli();
        String id = UUID.randomUUID().toString();
        try (Connection connection = db.connection()) {
            connection.setAutoCommit(false);
            try {
                int count = countRows(connection, "SELECT COUNT(*) FROM bead_patterns WHERE user_id=?", userId);
                if (count >= MAX_PATTERNS_PER_USER) {
                    throw new BeadValidationException("最多保存 " + MAX_PATTERNS_PER_USER + " 份云端图纸，请先删除不需要的图纸");
                }
                String sourceImageId = verifyOwnedImage(connection, userId, clean.sourceImageId());
                String sql = DatabaseDialect.rewrite(db.url(),
                    "INSERT INTO bead_patterns(id,user_id,name,board_size,width,height,palette_id," +
                    "total_beads,completed_beads,thumbnail_data_url,source_image_id,payload,created_at,updated_at) " +
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?::jsonb,?,?)"
                );
                try (PreparedStatement insert = connection.prepareStatement(sql)) {
                    insert.setString(1, id);
                    insert.setLong(2, userId);
                    insert.setString(3, clean.name());
                    insert.setInt(4, clean.boardSize());
                    insert.setInt(5, clean.width());
                    insert.setInt(6, clean.height());
                    insert.setString(7, clean.paletteId());
                    insert.setInt(8, clean.totalBeads());
                    insert.setInt(9, clean.completedBeads());
                    insert.setString(10, clean.thumbnailDataUrl());
                    insert.setString(11, sourceImageId);
                    insert.setString(12, clean.payloadJson());
                    insert.setLong(13, now);
                    insert.setLong(14, now);
                    insert.executeUpdate();
                }
                connection.commit();
                return new PatternSummary(
                    id, clean.name(), clean.boardSize(), clean.width(), clean.height(),
                    clean.paletteId(), clean.totalBeads(), clean.completedBeads(),
                    clean.thumbnailDataUrl(), sourceImageId, now, now
                );
            } catch (Exception exception) {
                connection.rollback();
                throw exception;
            }
        }
    }

    public PatternSummary updatePattern(long userId, String patternId, PatternSaveInput input) throws Exception {
        String cleanId = cleanId(patternId, "图纸 ID 无效");
        ValidatedPattern clean = validatePattern(input);
        DatabaseConnection db = open();
        long now = Instant.now().toEpochMilli();
        try (Connection connection = db.connection()) {
            connection.setAutoCommit(false);
            try {
                long createdAt = findPatternCreatedAt(connection, userId, cleanId);
                String sourceImageId = verifyOwnedImage(connection, userId, clean.sourceImageId());
                String sql = DatabaseDialect.rewrite(db.url(),
                    "UPDATE bead_patterns SET name=?,board_size=?,width=?,height=?,palette_id=?," +
                    "total_beads=?,completed_beads=?,thumbnail_data_url=?,source_image_id=?," +
                    "payload=?::jsonb,updated_at=? WHERE id=? AND user_id=?"
                );
                try (PreparedStatement update = connection.prepareStatement(sql)) {
                    update.setString(1, clean.name());
                    update.setInt(2, clean.boardSize());
                    update.setInt(3, clean.width());
                    update.setInt(4, clean.height());
                    update.setString(5, clean.paletteId());
                    update.setInt(6, clean.totalBeads());
                    update.setInt(7, clean.completedBeads());
                    update.setString(8, clean.thumbnailDataUrl());
                    update.setString(9, sourceImageId);
                    update.setString(10, clean.payloadJson());
                    update.setLong(11, now);
                    update.setString(12, cleanId);
                    update.setLong(13, userId);
                    if (update.executeUpdate() == 0) {
                        throw new BeadNotFoundException("未找到指定图纸");
                    }
                }
                connection.commit();
                return new PatternSummary(
                    cleanId, clean.name(), clean.boardSize(), clean.width(), clean.height(),
                    clean.paletteId(), clean.totalBeads(), clean.completedBeads(),
                    clean.thumbnailDataUrl(), sourceImageId, createdAt, now
                );
            } catch (Exception exception) {
                connection.rollback();
                throw exception;
            }
        }
    }

    public PatternSummary renamePattern(long userId, String patternId, String rawName) throws Exception {
        String cleanId = cleanId(patternId, "图纸 ID 无效");
        String name = cleanName(rawName, "未命名图纸");
        DatabaseConnection db = open();
        long now = Instant.now().toEpochMilli();
        try (Connection connection = db.connection()) {
            connection.setAutoCommit(false);
            try {
                try (PreparedStatement update = connection.prepareStatement(
                    "UPDATE bead_patterns SET name=?,updated_at=? WHERE id=? AND user_id=?"
                )) {
                    update.setString(1, name);
                    update.setLong(2, now);
                    update.setString(3, cleanId);
                    update.setLong(4, userId);
                    if (update.executeUpdate() == 0) {
                        throw new BeadNotFoundException("未找到指定图纸");
                    }
                }
                PatternSummary summary;
                try (PreparedStatement query = connection.prepareStatement(
                    "SELECT id,name,board_size,width,height,palette_id,total_beads,completed_beads," +
                    "thumbnail_data_url,source_image_id,created_at,updated_at " +
                    "FROM bead_patterns WHERE id=? AND user_id=?"
                )) {
                    query.setString(1, cleanId);
                    query.setLong(2, userId);
                    try (ResultSet rows = query.executeQuery()) {
                        if (!rows.next()) throw new BeadNotFoundException("未找到指定图纸");
                        summary = readPatternSummary(rows);
                    }
                }
                connection.commit();
                return summary;
            } catch (Exception exception) {
                connection.rollback();
                throw exception;
            }
        }
    }

    public void deletePattern(long userId, String patternId) throws Exception {
        String cleanId = cleanId(patternId, "图纸 ID 无效");
        DatabaseConnection db = open();
        try (Connection connection = db.connection();
             PreparedStatement delete = connection.prepareStatement(
                 "DELETE FROM bead_patterns WHERE id=? AND user_id=?"
             )) {
            delete.setString(1, cleanId);
            delete.setLong(2, userId);
            if (delete.executeUpdate() == 0) {
                throw new BeadNotFoundException("未找到指定图纸");
            }
        }
    }

    public List<ImageSummary> listImages(long userId) throws Exception {
        DatabaseConnection db = open();
        try (Connection connection = db.connection();
             PreparedStatement statement = connection.prepareStatement(
                 "SELECT id,name,mime_type,width,height,size_bytes,created_at " +
                 "FROM bead_images WHERE user_id=? ORDER BY created_at DESC"
             )) {
            statement.setLong(1, userId);
            List<ImageSummary> items = new ArrayList<>();
            try (ResultSet rows = statement.executeQuery()) {
                while (rows.next()) {
                    items.add(readImageSummary(rows));
                }
            }
            return items;
        }
    }

    public ImageSummary saveImage(long userId, String rawName, byte[] bytes, Integer requestedWidth, Integer requestedHeight) throws Exception {
        if (bytes == null || bytes.length == 0) {
            throw new BeadValidationException("请选择要保存的图片文件");
        }
        if (bytes.length > MAX_IMAGE_BYTES) {
            throw new BeadValidationException("单张图片不能超过 5 MB");
        }
        DetectedImageFormat format = detectFormat(bytes);
        if (format == null) {
            throw new BeadValidationException("仅支持保存 PNG、JPEG 或 WebP 图片");
        }
        int[] dimensions = resolveDimensions(bytes, requestedWidth, requestedHeight);
        String name = cleanName(rawName, "上传图片" + format.extension());
        String sha256 = sha256Hex(bytes);

        DatabaseConnection db = open();
        Path storageRoot = storageRoot(db.url());
        Path userDir = userImageDirectory(storageRoot, userId);
        Files.createDirectories(userDir);

        Path writtenFile = null;
        try (Connection connection = db.connection()) {
            connection.setAutoCommit(false);
            try {
                ImageRecord existing = findImageBySha(connection, userId, sha256);
                if (existing != null) {
                    Path existingPath = resolveUserFile(storageRoot, userId, existing.relativePath());
                    if (!Files.exists(existingPath)) {
                        writeFileAtomically(existingPath, bytes);
                    }
                    connection.commit();
                    return existing.summary();
                }

                int count = countRows(connection, "SELECT COUNT(*) FROM bead_images WHERE user_id=?", userId);
                if (count >= MAX_IMAGES_PER_USER) {
                    throw new BeadValidationException("最多保存 " + MAX_IMAGES_PER_USER + " 张云端原图，请先删除旧图片");
                }
                long usedBytes = sumBytes(connection, userId);
                if (usedBytes + bytes.length > MAX_USER_IMAGE_BYTES) {
                    throw new BeadValidationException("云端原图存储空间已达上限（150 MB），请先清理旧图片");
                }

                String id = UUID.randomUUID().toString();
                String fileName = id + format.extension();
                String relativePath = "user-" + userId + "/" + fileName;
                writtenFile = resolveUserFile(storageRoot, userId, relativePath);
                writeFileAtomically(writtenFile, bytes);

                long now = Instant.now().toEpochMilli();
                try (PreparedStatement insert = connection.prepareStatement(
                    "INSERT INTO bead_images(id,user_id,name,mime_type,width,height,size_bytes,sha256,relative_path,created_at) " +
                    "VALUES (?,?,?,?,?,?,?,?,?,?)"
                )) {
                    insert.setString(1, id);
                    insert.setLong(2, userId);
                    insert.setString(3, name);
                    insert.setString(4, format.mimeType());
                    insert.setInt(5, dimensions[0]);
                    insert.setInt(6, dimensions[1]);
                    insert.setInt(7, bytes.length);
                    insert.setString(8, sha256);
                    insert.setString(9, relativePath);
                    insert.setLong(10, now);
                    insert.executeUpdate();
                }
                connection.commit();
                return new ImageSummary(id, name, format.mimeType(), dimensions[0], dimensions[1], bytes.length, now, imageContentUrl(id));
            } catch (Exception exception) {
                connection.rollback();
                if (writtenFile != null) {
                    try { Files.deleteIfExists(writtenFile); } catch (IOException ignored) {}
                }
                throw exception;
            }
        }
    }

    public ImageBinary readImageContent(long userId, String imageId) throws Exception {
        String cleanId = cleanId(imageId, "图片 ID 无效");
        DatabaseConnection db = open();
        Path storageRoot = storageRoot(db.url());
        try (Connection connection = db.connection();
             PreparedStatement query = connection.prepareStatement(
                 "SELECT name,mime_type,relative_path FROM bead_images WHERE id=? AND user_id=?"
             )) {
            query.setString(1, cleanId);
            query.setLong(2, userId);
            try (ResultSet rows = query.executeQuery()) {
                if (!rows.next()) throw new BeadNotFoundException("未找到指定图片");
                String name = rows.getString("name");
                String mimeType = rows.getString("mime_type");
                String relativePath = rows.getString("relative_path");
                Path file = resolveUserFile(storageRoot, userId, relativePath);
                if (!Files.isRegularFile(file)) {
                    throw new BeadNotFoundException("图片文件已不存在");
                }
                return new ImageBinary(name, mimeType, Files.readAllBytes(file));
            }
        }
    }

    public void deleteImage(long userId, String imageId) throws Exception {
        String cleanId = cleanId(imageId, "图片 ID 无效");
        DatabaseConnection db = open();
        Path storageRoot = storageRoot(db.url());
        Path fileToDelete;
        try (Connection connection = db.connection()) {
            connection.setAutoCommit(false);
            try {
                String relativePath;
                try (PreparedStatement query = connection.prepareStatement(
                    "SELECT relative_path FROM bead_images WHERE id=? AND user_id=?"
                )) {
                    query.setString(1, cleanId);
                    query.setLong(2, userId);
                    try (ResultSet rows = query.executeQuery()) {
                        if (!rows.next()) throw new BeadNotFoundException("未找到指定图片");
                        relativePath = rows.getString("relative_path");
                    }
                }
                fileToDelete = resolveUserFile(storageRoot, userId, relativePath);
                try (PreparedStatement unlink = connection.prepareStatement(
                    "UPDATE bead_patterns SET source_image_id=NULL WHERE source_image_id=? AND user_id=?"
                )) {
                    unlink.setString(1, cleanId);
                    unlink.setLong(2, userId);
                    unlink.executeUpdate();
                }
                try (PreparedStatement delete = connection.prepareStatement(
                    "DELETE FROM bead_images WHERE id=? AND user_id=?"
                )) {
                    delete.setString(1, cleanId);
                    delete.setLong(2, userId);
                    delete.executeUpdate();
                }
                connection.commit();
            } catch (Exception exception) {
                connection.rollback();
                throw exception;
            }
        }
        Files.deleteIfExists(fileToDelete);
    }

    Path storageRoot(LegacyDatabaseUrl database) {
        String configured = AppEnvironment.beadStorageDir(environment);
        if (configured != null) {
            return Path.of(configured).toAbsolutePath().normalize();
        }
        if (database.isSqlite()) {
            String raw = database.jdbcUrl().substring("jdbc:sqlite:".length());
            int query = raw.indexOf('?');
            if (query >= 0) raw = raw.substring(0, query);
            if (!raw.isBlank() && !raw.equals(":memory:") && !raw.startsWith("file::memory:")) {
                Path parent = Path.of(raw).toAbsolutePath().normalize().getParent();
                if (parent != null) {
                    return parent.resolve("bead-images").toAbsolutePath().normalize();
                }
            }
        }
        return Path.of("data", "bead-images").toAbsolutePath().normalize();
    }

    private Path userImageDirectory(Path storageRoot, long userId) {
        if (userId <= 0) throw new BeadValidationException("用户标识无效");
        return storageRoot.resolve("user-" + userId).normalize();
    }

    private Path resolveUserFile(Path storageRoot, long userId, String relativePath) {
        Path userDir = userImageDirectory(storageRoot, userId);
        Path target = storageRoot.resolve(relativePath).normalize();
        if (!target.startsWith(userDir) || target.equals(userDir)) {
            throw new BeadValidationException("图片存储路径无效");
        }
        return target;
    }

    private void writeFileAtomically(Path target, byte[] bytes) throws IOException {
        Files.createDirectories(target.getParent());
        Path temp = target.resolveSibling(target.getFileName().toString() + ".tmp");
        try {
            Files.write(temp, bytes);
            try {
                Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException ignored) {
                Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(temp);
        }
    }

    private DatabaseConnection open() throws Exception {
        String rawUrl = AppEnvironment.databaseUrl(environment);
        if (rawUrl == null || rawUrl.isBlank()) {
            throw new BeadDisabledException("服务器尚未配置数据库，云端保存暂不可用");
        }
        LegacyDatabaseUrl url = LegacyDatabaseUrl.parse(rawUrl);
        Properties properties = new Properties();
        if (url.username() != null) properties.setProperty("user", url.username());
        if (url.password() != null) properties.setProperty("password", url.password());
        properties.setProperty("ApplicationName", "job-tracker-bead-storage");
        return new DatabaseConnection(url, PooledConnections.open(url, properties));
    }

    private ValidatedPattern validatePattern(PatternSaveInput input) {
        if (input == null || input.payload() == null || !input.payload().isObject()) {
            throw new BeadValidationException("图纸数据格式不正确");
        }
        String name = cleanName(input.name(), "未命名图纸");
        int boardSize = input.boardSize() == null ? 52 : input.boardSize();
        if (boardSize < 1 || boardSize > 256) throw new BeadValidationException("底板规格无效");
        int width = input.width() == null ? 0 : input.width();
        int height = input.height() == null ? 0 : input.height();
        if (width < 1 || width > 256 || height < 1 || height > 256) {
            throw new BeadValidationException("图纸尺寸无效");
        }
        String paletteId = input.paletteId() == null ? "" : input.paletteId().trim();
        if (paletteId.isEmpty() || paletteId.length() > 64) {
            throw new BeadValidationException("色板标识无效");
        }
        int totalBeads = Math.max(0, input.totalBeads() == null ? 0 : input.totalBeads());
        int completedBeads = Math.max(0, Math.min(totalBeads, input.completedBeads() == null ? 0 : input.completedBeads()));
        String thumbnail = input.thumbnailDataUrl() == null ? "" : input.thumbnailDataUrl().trim();
        if (!thumbnail.isEmpty()) {
            boolean validPrefix = thumbnail.startsWith("data:image/png;base64,")
                || thumbnail.startsWith("data:image/webp;base64,")
                || thumbnail.startsWith("data:image/jpeg;base64,");
            if (!validPrefix || thumbnail.length() > MAX_THUMBNAIL_LENGTH) {
                throw new BeadValidationException("图纸缩略图格式无效或过大");
            }
        }
        String sourceImageId = input.sourceImageId() == null || input.sourceImageId().isBlank()
            ? null
            : cleanId(input.sourceImageId(), "原图 ID 无效");
        String payloadJson = mapper.writeValueAsString(input.payload());
        if (payloadJson.getBytes(StandardCharsets.UTF_8).length > MAX_PAYLOAD_BYTES) {
            throw new BeadValidationException("图纸数据体积超过上限（2 MB）");
        }
        return new ValidatedPattern(name, boardSize, width, height, paletteId, totalBeads, completedBeads, thumbnail, sourceImageId, payloadJson);
    }

    private String verifyOwnedImage(Connection connection, long userId, String sourceImageId) throws Exception {
        if (sourceImageId == null) return null;
        try (PreparedStatement query = connection.prepareStatement(
            "SELECT 1 FROM bead_images WHERE id=? AND user_id=?"
        )) {
            query.setString(1, sourceImageId);
            query.setLong(2, userId);
            try (ResultSet rows = query.executeQuery()) {
                if (!rows.next()) throw new BeadValidationException("关联的原图不存在或无权访问");
            }
        }
        return sourceImageId;
    }

    private long findPatternCreatedAt(Connection connection, long userId, String patternId) throws Exception {
        try (PreparedStatement query = connection.prepareStatement(
            "SELECT created_at FROM bead_patterns WHERE id=? AND user_id=?"
        )) {
            query.setString(1, patternId);
            query.setLong(2, userId);
            try (ResultSet rows = query.executeQuery()) {
                if (!rows.next()) throw new BeadNotFoundException("未找到指定图纸");
                return rows.getLong("created_at");
            }
        }
    }

    private ImageSummary findImageSummary(Connection connection, long userId, String imageId) throws Exception {
        try (PreparedStatement query = connection.prepareStatement(
            "SELECT id,name,mime_type,width,height,size_bytes,created_at FROM bead_images WHERE id=? AND user_id=?"
        )) {
            query.setString(1, imageId);
            query.setLong(2, userId);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() ? readImageSummary(rows) : null;
            }
        }
    }

    private ImageRecord findImageBySha(Connection connection, long userId, String sha256) throws Exception {
        try (PreparedStatement query = connection.prepareStatement(
            "SELECT id,name,mime_type,width,height,size_bytes,relative_path,created_at " +
            "FROM bead_images WHERE user_id=? AND sha256=? LIMIT 1"
        )) {
            query.setLong(1, userId);
            query.setString(2, sha256);
            try (ResultSet rows = query.executeQuery()) {
                if (!rows.next()) return null;
                return new ImageRecord(readImageSummary(rows), rows.getString("relative_path"));
            }
        }
    }

    private int countRows(Connection connection, String sql, long userId) throws Exception {
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setLong(1, userId);
            try (ResultSet rows = statement.executeQuery()) {
                return rows.next() ? rows.getInt(1) : 0;
            }
        }
    }

    private long sumBytes(Connection connection, long userId) throws Exception {
        try (PreparedStatement statement = connection.prepareStatement(
            "SELECT COALESCE(SUM(size_bytes), 0) FROM bead_images WHERE user_id=?"
        )) {
            statement.setLong(1, userId);
            try (ResultSet rows = statement.executeQuery()) {
                return rows.next() ? rows.getLong(1) : 0L;
            }
        }
    }

    private static PatternSummary readPatternSummary(ResultSet rows) throws Exception {
        return new PatternSummary(
            rows.getString("id"),
            rows.getString("name"),
            rows.getInt("board_size"),
            rows.getInt("width"),
            rows.getInt("height"),
            rows.getString("palette_id"),
            rows.getInt("total_beads"),
            rows.getInt("completed_beads"),
            rows.getString("thumbnail_data_url"),
            rows.getString("source_image_id"),
            rows.getLong("created_at"),
            rows.getLong("updated_at")
        );
    }

    private static ImageSummary readImageSummary(ResultSet rows) throws Exception {
        String id = rows.getString("id");
        return new ImageSummary(
            id,
            rows.getString("name"),
            rows.getString("mime_type"),
            rows.getInt("width"),
            rows.getInt("height"),
            rows.getInt("size_bytes"),
            rows.getLong("created_at"),
            imageContentUrl(id)
        );
    }

    private static String imageContentUrl(String id) {
        return "/api/poc/bead/images/" + id + "/content";
    }

    private static String cleanId(String value, String message) {
        if (value == null || value.isBlank() || value.length() > 64 || !value.matches("[A-Za-z0-9-]+")) {
            throw new BeadValidationException(message);
        }
        return value;
    }

    private static String cleanName(String raw, String fallback) {
        String trimmed = raw == null ? "" : raw.replaceAll("[\\r\\n\\t]+", " ").trim();
        if (trimmed.isEmpty()) return fallback;
        return trimmed.length() <= MAX_NAME_LENGTH ? trimmed : trimmed.substring(0, MAX_NAME_LENGTH);
    }

    private static int[] resolveDimensions(byte[] bytes, Integer requestedWidth, Integer requestedHeight) {
        if (requestedWidth != null && requestedHeight != null
            && requestedWidth >= 1 && requestedWidth <= 16_000
            && requestedHeight >= 1 && requestedHeight <= 16_000) {
            return new int[] { requestedWidth, requestedHeight };
        }
        try {
            BufferedImage image = ImageIO.read(new ByteArrayInputStream(bytes));
            if (image != null && image.getWidth() > 0 && image.getHeight() > 0) {
                return new int[] { image.getWidth(), image.getHeight() };
            }
        } catch (IOException ignored) {}
        return new int[] { 1, 1 };
    }

    static DetectedImageFormat detectFormat(byte[] bytes) {
        if (bytes.length >= 8
            && (bytes[0] & 0xFF) == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47
            && bytes[4] == 0x0D && bytes[5] == 0x0A && bytes[6] == 0x1A && bytes[7] == 0x0A) {
            return new DetectedImageFormat("image/png", ".png");
        }
        if (bytes.length >= 3
            && (bytes[0] & 0xFF) == 0xFF && (bytes[1] & 0xFF) == 0xD8 && (bytes[2] & 0xFF) == 0xFF) {
            return new DetectedImageFormat("image/jpeg", ".jpg");
        }
        if (bytes.length >= 12
            && bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
            && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P') {
            return new DetectedImageFormat("image/webp", ".webp");
        }
        return null;
    }

    private static String sha256Hex(byte[] bytes) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        return HexFormat.of().formatHex(digest.digest(bytes));
    }

    private record DatabaseConnection(LegacyDatabaseUrl url, Connection connection) {}
    private record ImageRecord(ImageSummary summary, String relativePath) {}
    record DetectedImageFormat(String mimeType, String extension) {}
    private record ValidatedPattern(
        String name,
        int boardSize,
        int width,
        int height,
        String paletteId,
        int totalBeads,
        int completedBeads,
        String thumbnailDataUrl,
        String sourceImageId,
        String payloadJson
    ) {}

    public record PatternSaveInput(
        String name,
        Integer boardSize,
        Integer width,
        Integer height,
        String paletteId,
        Integer totalBeads,
        Integer completedBeads,
        String thumbnailDataUrl,
        String sourceImageId,
        JsonNode payload
    ) {}

    public record PatternSummary(
        String id,
        String name,
        int boardSize,
        int width,
        int height,
        String paletteId,
        int totalBeads,
        int completedBeads,
        String thumbnailDataUrl,
        String sourceImageId,
        long createdAt,
        long updatedAt
    ) {}

    public record PatternDetail(
        PatternSummary pattern,
        JsonNode payload,
        ImageSummary sourceImage
    ) {}

    public record ImageSummary(
        String id,
        String name,
        String mimeType,
        int width,
        int height,
        int sizeBytes,
        long createdAt,
        String url
    ) {}

    public record ImageBinary(String name, String mimeType, byte[] content) {}

    public static class BeadValidationException extends RuntimeException {
        public BeadValidationException(String message) { super(message); }
    }

    public static class BeadNotFoundException extends RuntimeException {
        public BeadNotFoundException(String message) { super(message); }
    }

    public static class BeadDisabledException extends RuntimeException {
        public BeadDisabledException(String message) { super(message); }
    }
}
