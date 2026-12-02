package com.jobtracker.careerflow.web;

import com.jobtracker.careerflow.database.LegacyReadService.LegacyUser;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class BeadModuleTest {

    @Test
    void redirectsBeadEntryUrlsToHiddenHashRouteWithNoIndexHeader() {
        BeadModuleController controller = new BeadModuleController();

        var response = controller.redirectToHiddenModule();

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.FOUND);
        assertThat(response.getHeaders().getFirst(HttpHeaders.LOCATION)).isEqualTo("/#/bead");
        assertThat(response.getHeaders().getFirst("X-Robots-Tag")).isEqualTo("noindex, nofollow");
    }

    @Test
    void blocksUnauthenticatedRequestsToBeadStudioAssets() throws Exception {
        AuthController authController = mock(AuthController.class);
        BeadAccessFilter filter = new BeadAccessFilter(authController);
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/bead-studio/index.html");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertThat(response.getStatus()).isEqualTo(HttpStatus.UNAUTHORIZED.value());
        assertThat(response.getHeader("X-Robots-Tag")).isEqualTo("noindex, nofollow");
        assertThat(chain.getRequest()).isNull();
    }

    @Test
    void allowsAuthenticatedRequestsToBeadStudioAssets() throws Exception {
        AuthController authController = mock(AuthController.class);
        LegacyUser user = new LegacyUser(1, "user@example.com", "salt", "hash", false);
        when(authController.authenticatedUser("valid-token")).thenReturn(Optional.of(user));
        BeadAccessFilter filter = new BeadAccessFilter(authController);

        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/bead-studio/index.html");
        request.setCookies(new Cookie(AuthController.COOKIE_NAME, "valid-token"));
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertThat(response.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(chain.getRequest()).isSameAs(request);
    }

    @Test
    void relaxesFramingAndBlobImagesOnlyForBeadStudioResponses() throws Exception {
        SecurityHeadersFilter filter = new SecurityHeadersFilter();

        MockHttpServletRequest beadRequest = new MockHttpServletRequest("GET", "/bead-studio/index.html");
        MockHttpServletResponse beadResponse = new MockHttpServletResponse();
        filter.doFilter(beadRequest, beadResponse, new MockFilterChain());

        assertThat(beadResponse.getHeader("X-Frame-Options")).isEqualTo("SAMEORIGIN");
        assertThat(beadResponse.getHeader("X-Robots-Tag")).isEqualTo("noindex, nofollow");
        assertThat(beadResponse.getHeader("Content-Security-Policy"))
            .contains("img-src 'self' data: blob:;")
            .contains("frame-ancestors 'self';");

        MockHttpServletRequest rootRequest = new MockHttpServletRequest("GET", "/");
        MockHttpServletResponse rootResponse = new MockHttpServletResponse();
        filter.doFilter(rootRequest, rootResponse, new MockFilterChain());

        assertThat(rootResponse.getHeader("X-Frame-Options")).isEqualTo("DENY");
        assertThat(rootResponse.getHeader("X-Robots-Tag")).isNull();
        assertThat(rootResponse.getHeader("Content-Security-Policy"))
            .contains("img-src 'self' data:;")
            .contains("frame-ancestors 'none';");
    }
}
