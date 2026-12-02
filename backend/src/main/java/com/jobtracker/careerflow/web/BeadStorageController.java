package com.jobtracker.careerflow.web;

import com.jobtracker.careerflow.database.BeadStorageService;
import com.jobtracker.careerflow.database.BeadStorageService.BeadDisabledException;
import com.jobtracker.careerflow.database.BeadStorageService.BeadNotFoundException;
import com.jobtracker.careerflow.database.BeadStorageService.BeadValidationException;
import com.jobtracker.careerflow.database.BeadStorageService.ImageBinary;
import com.jobtracker.careerflow.database.BeadStorageService.PatternSaveInput;
import com.jobtracker.careerflow.database.LegacyReadService.LegacyUser;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.net.URI;
import java.time.Duration;
import java.util.Map;
import java.util.Optional;

@RestController
@RequestMapping("/api/poc/bead")
public class BeadStorageController {
    private static final Logger LOGGER = LoggerFactory.getLogger(BeadStorageController.class);

    private final AuthController auth;
    private final BeadStorageService storage;

    public BeadStorageController(AuthController auth, BeadStorageService storage) {
        this.auth = auth;
        this.storage = storage;
    }

    @GetMapping("/patterns")
    public ResponseEntity<?> listPatterns(@CookieValue(value = AuthController.COOKIE_NAME, required = false) String token) {
        try {
            Optional<LegacyUser> user = auth.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            return okNoStore(Map.of("patterns", storage.listPatterns(user.get().id())));
        } catch (Exception exception) {
            return mapException("listPatterns", exception);
        }
    }

    @GetMapping("/patterns/{id}")
    public ResponseEntity<?> getPattern(
        @CookieValue(value = AuthController.COOKIE_NAME, required = false) String token,
        @PathVariable("id") String id
    ) {
        try {
            Optional<LegacyUser> user = auth.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            return okNoStore(storage.getPattern(user.get().id(), id));
        } catch (Exception exception) {
            return mapException("getPattern", exception);
        }
    }

    @PostMapping("/patterns")
    public ResponseEntity<?> createPattern(
        @CookieValue(value = AuthController.COOKIE_NAME, required = false) String token,
        @RequestBody PatternSaveInput body,
        HttpServletRequest request
    ) {
        if (!sameOrigin(request)) return error(HttpStatus.FORBIDDEN, "请求来源无效");
        try {
            Optional<LegacyUser> user = auth.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            return ResponseEntity.status(HttpStatus.CREATED)
                .cacheControl(CacheControl.noStore())
                .header("X-Robots-Tag", "noindex, nofollow")
                .body(Map.of("pattern", storage.createPattern(user.get().id(), body)));
        } catch (Exception exception) {
            return mapException("createPattern", exception);
        }
    }

    @PutMapping("/patterns/{id}")
    public ResponseEntity<?> updatePattern(
        @CookieValue(value = AuthController.COOKIE_NAME, required = false) String token,
        @PathVariable("id") String id,
        @RequestBody PatternSaveInput body,
        HttpServletRequest request
    ) {
        if (!sameOrigin(request)) return error(HttpStatus.FORBIDDEN, "请求来源无效");
        try {
            Optional<LegacyUser> user = auth.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            return okNoStore(Map.of("pattern", storage.updatePattern(user.get().id(), id, body)));
        } catch (Exception exception) {
            return mapException("updatePattern", exception);
        }
    }

    @PatchMapping("/patterns/{id}/rename")
    public ResponseEntity<?> renamePattern(
        @CookieValue(value = AuthController.COOKIE_NAME, required = false) String token,
        @PathVariable("id") String id,
        @RequestBody RenameRequest body,
        HttpServletRequest request
    ) {
        if (!sameOrigin(request)) return error(HttpStatus.FORBIDDEN, "请求来源无效");
        try {
            Optional<LegacyUser> user = auth.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            String name = body == null ? null : body.name();
            return okNoStore(Map.of("pattern", storage.renamePattern(user.get().id(), id, name)));
        } catch (Exception exception) {
            return mapException("renamePattern", exception);
        }
    }

    @DeleteMapping("/patterns/{id}")
    public ResponseEntity<?> deletePattern(
        @CookieValue(value = AuthController.COOKIE_NAME, required = false) String token,
        @PathVariable("id") String id,
        HttpServletRequest request
    ) {
        if (!sameOrigin(request)) return error(HttpStatus.FORBIDDEN, "请求来源无效");
        try {
            Optional<LegacyUser> user = auth.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            storage.deletePattern(user.get().id(), id);
            return okNoStore(Map.of("ok", true));
        } catch (Exception exception) {
            return mapException("deletePattern", exception);
        }
    }

    @GetMapping("/images")
    public ResponseEntity<?> listImages(@CookieValue(value = AuthController.COOKIE_NAME, required = false) String token) {
        try {
            Optional<LegacyUser> user = auth.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            return okNoStore(Map.of("images", storage.listImages(user.get().id())));
        } catch (Exception exception) {
            return mapException("listImages", exception);
        }
    }

    @PostMapping(value = "/images", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<?> uploadImage(
        @CookieValue(value = AuthController.COOKIE_NAME, required = false) String token,
        @RequestParam("file") MultipartFile file,
        @RequestParam(value = "name", required = false) String name,
        @RequestParam(value = "width", required = false) Integer width,
        @RequestParam(value = "height", required = false) Integer height,
        HttpServletRequest request
    ) {
        if (!sameOrigin(request)) return error(HttpStatus.FORBIDDEN, "请求来源无效");
        try {
            Optional<LegacyUser> user = auth.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            String resolvedName = (name != null && !name.isBlank()) ? name : file.getOriginalFilename();
            var saved = storage.saveImage(user.get().id(), resolvedName, file.getBytes(), width, height);
            return ResponseEntity.status(HttpStatus.CREATED)
                .cacheControl(CacheControl.noStore())
                .header("X-Robots-Tag", "noindex, nofollow")
                .body(Map.of("image", saved));
        } catch (Exception exception) {
            return mapException("uploadImage", exception);
        }
    }

    @GetMapping("/images/{id}/content")
    public ResponseEntity<?> readImageContent(
        @CookieValue(value = AuthController.COOKIE_NAME, required = false) String token,
        @PathVariable("id") String id
    ) {
        try {
            Optional<LegacyUser> user = auth.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            ImageBinary binary = storage.readImageContent(user.get().id(), id);
            return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(binary.mimeType()))
                .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePrivate())
                .header("X-Robots-Tag", "noindex, nofollow")
                .body(binary.content());
        } catch (Exception exception) {
            return mapException("readImageContent", exception);
        }
    }

    @DeleteMapping("/images/{id}")
    public ResponseEntity<?> deleteImage(
        @CookieValue(value = AuthController.COOKIE_NAME, required = false) String token,
        @PathVariable("id") String id,
        HttpServletRequest request
    ) {
        if (!sameOrigin(request)) return error(HttpStatus.FORBIDDEN, "请求来源无效");
        try {
            Optional<LegacyUser> user = auth.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            storage.deleteImage(user.get().id(), id);
            return okNoStore(Map.of("ok", true));
        } catch (Exception exception) {
            return mapException("deleteImage", exception);
        }
    }

    private ResponseEntity<?> okNoStore(Object body) {
        return ResponseEntity.ok()
            .cacheControl(CacheControl.noStore())
            .header("X-Robots-Tag", "noindex, nofollow")
            .body(body);
    }

    private ResponseEntity<?> mapException(String operation, Exception exception) {
        if (exception instanceof BeadValidationException) return error(HttpStatus.BAD_REQUEST, exception.getMessage());
        if (exception instanceof BeadNotFoundException) return error(HttpStatus.NOT_FOUND, exception.getMessage());
        if (exception instanceof BeadDisabledException) return error(HttpStatus.SERVICE_UNAVAILABLE, exception.getMessage());
        LOGGER.warn("Bead storage {} failed", operation, exception);
        return error(HttpStatus.SERVICE_UNAVAILABLE, "云端存储服务暂时不可用");
    }

    private ResponseEntity<Map<String, String>> error(HttpStatus status, String message) {
        return ResponseEntity.status(status)
            .cacheControl(CacheControl.noStore())
            .header("X-Robots-Tag", "noindex, nofollow")
            .body(Map.of("message", message));
    }

    private boolean sameOrigin(HttpServletRequest request) {
        String origin = request.getHeader("Origin");
        if (origin == null || origin.isBlank()) return true;
        try {
            URI value = URI.create(origin);
            String forwarded = request.getHeader("X-Forwarded-Proto");
            String scheme = forwarded == null || forwarded.isBlank() ? request.getScheme() : forwarded.split(",", 2)[0].trim();
            String host = request.getHeader("Host");
            return scheme.equalsIgnoreCase(value.getScheme()) && host != null && host.equalsIgnoreCase(value.getRawAuthority());
        } catch (IllegalArgumentException exception) {
            return false;
        }
    }

    public record RenameRequest(String name) {}
}
