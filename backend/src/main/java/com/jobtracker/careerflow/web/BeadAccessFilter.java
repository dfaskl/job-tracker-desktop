package com.jobtracker.careerflow.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

@Component
public class BeadAccessFilter extends OncePerRequestFilter {
    private static final Logger LOGGER = LoggerFactory.getLogger(BeadAccessFilter.class);

    private final AuthController authController;

    public BeadAccessFilter(AuthController authController) {
        this.authController = authController;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        return path == null || (!path.equals("/bead-studio") && !path.startsWith("/bead-studio/"));
    }

    @Override
    protected void doFilterInternal(
        HttpServletRequest request,
        HttpServletResponse response,
        FilterChain filterChain
    ) throws ServletException, IOException {
        String token = extractSessionToken(request);
        try {
            if (token == null || authController.authenticatedUser(token).isEmpty()) {
                writeRejected(response, HttpServletResponse.SC_UNAUTHORIZED, "请先登录求职进度本");
                return;
            }
        } catch (Exception exception) {
            LOGGER.warn("Bead studio authentication check failed", exception);
            writeRejected(response, HttpServletResponse.SC_SERVICE_UNAVAILABLE, "登录状态校验暂时不可用");
            return;
        }
        filterChain.doFilter(request, response);
    }

    private static String extractSessionToken(HttpServletRequest request) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) return null;
        for (Cookie cookie : cookies) {
            if (AuthController.COOKIE_NAME.equals(cookie.getName())) {
                return cookie.getValue();
            }
        }
        return null;
    }

    private static void writeRejected(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.setContentType("application/json;charset=UTF-8");
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("X-Robots-Tag", "noindex, nofollow");
        response.getWriter().write("{\"message\":\"" + message + "\"}");
    }
}
