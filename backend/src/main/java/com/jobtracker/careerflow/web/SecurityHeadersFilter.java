package com.jobtracker.careerflow.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

@Component
public class SecurityHeadersFilter extends OncePerRequestFilter {
    private static final String CONTENT_SECURITY_POLICY = String.join(" ",
        "default-src 'self';",
        "script-src 'self';",
        "style-src 'self';",
        "img-src 'self' data:;",
        "connect-src 'self';",
        "frame-ancestors 'none';",
        "base-uri 'self';",
        "form-action 'self'"
    );

    private static final String BEAD_STUDIO_CONTENT_SECURITY_POLICY = String.join(" ",
        "default-src 'self';",
        "script-src 'self';",
        "style-src 'self';",
        "img-src 'self' data: blob:;",
        "connect-src 'self';",
        "frame-ancestors 'self';",
        "base-uri 'self';",
        "form-action 'self'"
    );

    @Override
    protected void doFilterInternal(
        HttpServletRequest request,
        HttpServletResponse response,
        FilterChain filterChain
    ) throws ServletException, IOException {
        String path = request.getRequestURI();
        boolean beadStudioPath = isBeadStudioPath(path);
        response.setHeader("Content-Security-Policy", beadStudioPath ? BEAD_STUDIO_CONTENT_SECURITY_POLICY : CONTENT_SECURITY_POLICY);
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("X-Frame-Options", beadStudioPath ? "SAMEORIGIN" : "DENY");
        response.setHeader("Referrer-Policy", "no-referrer");
        if (beadStudioPath || isBeadEntryPath(path)) {
            response.setHeader("X-Robots-Tag", "noindex, nofollow");
        }
        response.setHeader("Cache-Control", path != null && path.startsWith("/assets/")
            ? "public, max-age=31536000, immutable"
            : "no-store");
        filterChain.doFilter(request, response);
    }

    private static boolean isBeadStudioPath(String path) {
        return path != null && (path.equals("/bead-studio") || path.startsWith("/bead-studio/"));
    }

    private static boolean isBeadEntryPath(String path) {
        return path != null && (path.equals("/bead") || path.equals("/bead/"));
    }
}
