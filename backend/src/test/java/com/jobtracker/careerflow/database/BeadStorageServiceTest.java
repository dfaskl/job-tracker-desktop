package com.jobtracker.careerflow.database;

import com.jobtracker.careerflow.config.DatabaseSchemaInitializer;
import com.jobtracker.careerflow.database.BeadStorageService.BeadNotFoundException;
import com.jobtracker.careerflow.database.BeadStorageService.BeadValidationException;
import com.jobtracker.careerflow.database.BeadStorageService.PatternSaveInput;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.mock.env.MockEnvironment;
import tools.jackson.databind.ObjectMapper;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class BeadStorageServiceTest {
    private BeadStorageService service;
    private Path imageRoot;
    private ObjectMapper mapper;

    @BeforeEach
    void setUp() throws Exception {
        mapper = new ObjectMapper();
        Path workspace = Path.of("target", "bead-storage-tests", UUID.randomUUID().toString()).toAbsolutePath();
        Files.createDirectories(workspace);
        Path dbFile = workspace.resolve("test.db");
        imageRoot = workspace.resolve("bead-images");
        String dbUrl = "sqlite:" + dbFile.toAbsolutePath();
        MockEnvironment environment = new MockEnvironment()
            .withProperty("APP_DATABASE_URL", dbUrl)
            .withProperty("BEAD_STORAGE_DIR", imageRoot.toAbsolutePath().toString());
        new DatabaseSchemaInitializer(environment).run(new DefaultApplicationArguments());
        try (var connection = DriverManager.getConnection("jdbc:sqlite:" + dbFile);
             var statement = connection.createStatement()) {
            statement.executeUpdate("INSERT INTO users(id,email,password_salt,password_hash) VALUES (1,'a@example.com','s','h')");
            statement.executeUpdate("INSERT INTO users(id,email,password_salt,password_hash) VALUES (2,'b@example.com','s','h')");
        }
        service = new BeadStorageService(environment, mapper);
    }

    @Test
    void storesImagesInSeparatePerUserFoldersAndDeduplicatesPerUser() throws Exception {
        byte[] png = samplePng(24, 18);

        var first = service.saveImage(1L, "fox.png", png, 24, 18);
        var duplicate = service.saveImage(1L, "fox-copy.png", png, 24, 18);
        var otherUser = service.saveImage(2L, "fox.png", png, 24, 18);

        assertThat(duplicate.id()).isEqualTo(first.id());
        assertThat(otherUser.id()).isNotEqualTo(first.id());

        Path user1File = imageRoot.resolve("user-1").resolve(first.id() + ".png");
        Path user2File = imageRoot.resolve("user-2").resolve(otherUser.id() + ".png");
        assertThat(Files.isRegularFile(user1File)).isTrue();
        assertThat(Files.isRegularFile(user2File)).isTrue();
        assertThat(service.readImageContent(1L, first.id()).content()).isEqualTo(png);
        assertThatThrownBy(() -> service.readImageContent(2L, first.id()))
            .isInstanceOf(BeadNotFoundException.class);
    }

    @Test
    void rejectsSvgAndInvalidImageBinaries() {
        byte[] svg = "<svg xmlns='http://www.w3.org/2000/svg'></svg>".getBytes(StandardCharsets.UTF_8);
        assertThatThrownBy(() -> service.saveImage(1L, "evil.svg", svg, 10, 10))
            .isInstanceOf(BeadValidationException.class)
            .hasMessageContaining("PNG");
    }

    @Test
    void supportsFullPatternLifecycleAndUnlinksDeletedSourceImage() throws Exception {
        byte[] png = samplePng(16, 16);
        var image = service.saveImage(1L, "cat.png", png, 16, 16);
        var payload = mapper.readTree("{\"project\":{\"name\":\"小猫\",\"width\":32,\"height\":32}}");

        var created = service.createPattern(1L, new PatternSaveInput(
            "小猫图纸", 52, 32, 32, "mard-221", 400, 20,
            "data:image/png;base64,iVBORw0KGgo=", image.id(), payload
        ));
        assertThat(service.listPatterns(1L)).hasSize(1);
        assertThat(service.listPatterns(2L)).isEmpty();

        var detail = service.getPattern(1L, created.id());
        assertThat(detail.sourceImage()).isNotNull();
        assertThat(detail.sourceImage().id()).isEqualTo(image.id());
        assertThat(detail.payload().path("project").path("name").asText()).isEqualTo("小猫");

        var updated = service.updatePattern(1L, created.id(), new PatternSaveInput(
            "小猫图纸 v2", 52, 32, 32, "mard-221", 400, 120,
            "data:image/png;base64,iVBORw0KGgo=", image.id(), payload
        ));
        assertThat(updated.completedBeads()).isEqualTo(120);

        var renamed = service.renamePattern(1L, created.id(), "重命名图纸");
        assertThat(renamed.name()).isEqualTo("重命名图纸");

        assertThatThrownBy(() -> service.getPattern(2L, created.id()))
            .isInstanceOf(BeadNotFoundException.class);

        service.deleteImage(1L, image.id());
        assertThat(Files.exists(imageRoot.resolve("user-1").resolve(image.id() + ".png"))).isFalse();
        var afterDeleteImage = service.getPattern(1L, created.id());
        assertThat(afterDeleteImage.pattern().sourceImageId()).isNull();
        assertThat(afterDeleteImage.sourceImage()).isNull();

        service.deletePattern(1L, created.id());
        assertThat(service.listPatterns(1L)).isEmpty();
    }

    private static byte[] samplePng(int width, int height) throws Exception {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB);
        image.setRGB(0, 0, 0xFF245641);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, "png", out);
        return out.toByteArray();
    }
}
