package com.jobtracker.careerflow.web;

import com.jobtracker.careerflow.ai.AiEndpointPolicy.UnsafeEndpointException;
import com.jobtracker.careerflow.database.AiService;
import com.jobtracker.careerflow.database.AiService.AiDisabledException;
import com.jobtracker.careerflow.database.AiService.AiRateLimitException;
import com.jobtracker.careerflow.database.AiService.AiResponseException;
import com.jobtracker.careerflow.database.AiService.AiValidationException;
import com.jobtracker.careerflow.database.LegacyReadService.LegacyUser;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.net.URI;
import java.util.Map;
import java.util.Optional;

@RestController
@RequestMapping("/api/poc/ai-sandbox")
public class AiController {
    private static final Logger LOGGER = LoggerFactory.getLogger(AiController.class);

    private final AuthController authController;
    private final AiService sandboxService;

    public AiController(AuthController authController, AiService sandboxService) {
        this.authController = authController;
        this.sandboxService = sandboxService;
    }

    @GetMapping("/status")
    public ResponseEntity<?> status() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(sandboxService.status());
    }

    @GetMapping("/config")
    public ResponseEntity<?> config(
        @CookieValue(value = AuthController.COOKIE_NAME, required = false) String token
    ) {
        try {
            Optional<LegacyUser> user = authController.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(sandboxService.config(user.get().email()));
        } catch (Exception exception) {
            return mapException("config-read", exception);
        }
    }

    @PostMapping("/config/reveal")
    public ResponseEntity<?> revealConfig(
        @CookieValue(value = AuthController.COOKIE_NAME, required = false) String token,
        HttpServletRequest request
    ) {
        if (!sameOrigin(request)) return error(HttpStatus.FORBIDDEN, "请求来源无效");
        try {
            Optional<LegacyUser> user = authController.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Map.of("apiKey", sandboxService.revealApiKey(user.get().email())));
        } catch (Exception exception) {
            return mapException("config-reveal", exception);
        }
    }

    @PostMapping("/config")
    public ResponseEntity<?> saveConfig(
        @CookieValue(value = AuthController.COOKIE_NAME, required = false) String token,
        @RequestBody ConfigRequest body,
        HttpServletRequest request
    ) {
        if (!sameOrigin(request)) return error(HttpStatus.FORBIDDEN, "请求来源无效");
        try {
            Optional<LegacyUser> user = authController.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            if (body == null) throw new AiValidationException("请求内容不能为空");
            return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(sandboxService.saveConfig(
                user.get().email(), body.apiUrl(), body.model(), body.apiKey(), body.clearApiKey()
            ));
        } catch (Exception exception) {
            return mapException("config-write", exception);
        }
    }

    @PostMapping("/recognize")
    public ResponseEntity<?> recognize(
        @CookieValue(value = AuthController.COOKIE_NAME, required = false) String token,
        @RequestBody RecognitionRequest body,
        HttpServletRequest request
    ) {
        if (!sameOrigin(request)) return error(HttpStatus.FORBIDDEN, "请求来源无效");
        try {
            Optional<LegacyUser> user = authController.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(
                sandboxService.recognize(user.get().email(), body == null ? null : body.body())
            );
        } catch (Exception exception) {
            return mapException("recognize", exception);
        }
    }

    @PostMapping("/recognize-offer")
    public ResponseEntity<?> recognizeOffer(
        @CookieValue(value = AuthController.COOKIE_NAME, required = false) String token,
        @RequestBody RecognitionRequest body,
        HttpServletRequest request
    ) {
        if (!sameOrigin(request)) return error(HttpStatus.FORBIDDEN, "请求来源无效");
        try {
            Optional<LegacyUser> user = authController.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(
                sandboxService.recognizeOffer(user.get().email(), body == null ? null : body.body())
            );
        } catch (Exception exception) {
            return mapException("recognize-offer", exception);
        }
    }

    @PostMapping("/normalize-application")
    public ResponseEntity<?> normalizeApplication(
        @CookieValue(value = AuthController.COOKIE_NAME, required = false) String token,
        @RequestBody NormalizeRequest body,
        HttpServletRequest request
    ) {
        if (!sameOrigin(request)) return error(HttpStatus.FORBIDDEN, "请求来源无效");
        try {
            Optional<LegacyUser> user = authController.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(
                sandboxService.normalizeApplication(user.get().email(), body == null ? null : body.application())
            );
        } catch (Exception exception) { return mapException("normalize-application", exception); }
    }
    @PostMapping("/schedule-advice")
    public ResponseEntity<?> scheduleAdvice(
        @CookieValue(value = AuthController.COOKIE_NAME, required = false) String token,
        @RequestBody ScheduleAdviceRequest body,
        HttpServletRequest request
    ) {
        if (!sameOrigin(request)) return error(HttpStatus.FORBIDDEN, "请求来源无效");
        try {
            Optional<LegacyUser> user = authController.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(
                sandboxService.scheduleAdvice(user.get().email(), body == null ? null : body.schedules())
            );
        } catch (Exception exception) {
            return mapException("schedule-advice", exception);
        }
    }
    @PostMapping("/daily-quote")
    public ResponseEntity<?> dailyQuote(
        @CookieValue(value = AuthController.COOKIE_NAME, required = false) String token,
        @RequestBody(required = false) DailyQuoteRequest body,
        HttpServletRequest request
    ) {
        if (!sameOrigin(request)) return error(HttpStatus.FORBIDDEN, "请求来源无效");
        try {
            Optional<LegacyUser> user = authController.authenticatedUser(token);
            if (user.isEmpty()) return error(HttpStatus.UNAUTHORIZED, "请先登录");
            return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(
                sandboxService.dailyQuote(user.get().email(), body == null ? null : body.date())
            );
        } catch (Exception exception) {
            return mapException("daily-quote", exception);
        }
    }
    private ResponseEntity<?> mapException(String operation, Exception exception) {
        if (exception instanceof AiValidationException || exception instanceof UnsafeEndpointException) {
            return error(HttpStatus.BAD_REQUEST, exception.getMessage());
        }
        if (exception instanceof AiRateLimitException) return error(HttpStatus.TOO_MANY_REQUESTS, exception.getMessage());
        if (exception instanceof AiDisabledException) return error(HttpStatus.SERVICE_UNAVAILABLE, exception.getMessage());
        if (exception instanceof AiResponseException) return error(HttpStatus.BAD_GATEWAY, exception.getMessage());
        LOGGER.warn("POC AI sandbox {} failed", operation, exception);
        return error(HttpStatus.SERVICE_UNAVAILABLE, "AI 服务暂时不可用");
    }

    private ResponseEntity<Map<String, String>> error(HttpStatus status, String message) {
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).body(Map.of("message", message));
    }

    private boolean sameOrigin(HttpServletRequest request) {
        String origin = request.getHeader("Origin");
        if (origin == null || origin.isBlank()) return true;
        try {
            URI value = URI.create(origin);
            String forwarded = request.getHeader("X-Forwarded-Proto");
            String scheme = forwarded == null || forwarded.isBlank()
                ? request.getScheme()
                : forwarded.split(",", 2)[0].trim();
            String host = request.getHeader("Host");
            return scheme.equalsIgnoreCase(value.getScheme())
                && host != null
                && host.equalsIgnoreCase(value.getRawAuthority());
        } catch (IllegalArgumentException exception) {
            return false;
        }
    }

    public record ConfigRequest(String apiUrl, String model, String apiKey, boolean clearApiKey) {}
    public record RecognitionRequest(String body) {}
    public record DailyQuoteRequest(String date) {}
    public record ScheduleAdviceRequest(tools.jackson.databind.JsonNode schedules) {}
    public record NormalizeRequest(tools.jackson.databind.JsonNode application) {}
}
