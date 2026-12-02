package com.jobtracker.careerflow.web;

import com.jobtracker.careerflow.database.BeadStorageService;
import com.jobtracker.careerflow.database.BeadStorageService.ImageSummary;
import com.jobtracker.careerflow.database.BeadStorageService.PatternSaveInput;
import com.jobtracker.careerflow.database.LegacyReadService.LegacyUser;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockMultipartFile;
import tools.jackson.databind.ObjectMapper;

import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class BeadStorageControllerTest {
    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void rejectsUnauthenticatedRequests() throws Exception {
        AuthController auth = mock(AuthController.class);
        BeadStorageService storage = mock(BeadStorageService.class);
        when(auth.authenticatedUser(null)).thenReturn(Optional.empty());
        BeadStorageController controller = new BeadStorageController(auth, storage);

        assertThat(controller.listPatterns(null).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(controller.listImages(null).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void rejectsCrossOriginMutations() throws Exception {
        AuthController auth = mock(AuthController.class);
        BeadStorageService storage = mock(BeadStorageService.class);
        BeadStorageController controller = new BeadStorageController(auth, storage);

        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/poc/bead/patterns");
        request.setScheme("https");
        request.addHeader("Host", "cry4offer.fun");
        request.addHeader("Origin", "https://evil.example");

        var response = controller.createPattern(
            "token",
            new PatternSaveInput("a", 52, 10, 10, "mard-221", 10, 0, "", null, mapper.createObjectNode()),
            request
        );
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void uploadsImageAndListsOwnedPatternsForAuthenticatedUser() throws Exception {
        AuthController auth = mock(AuthController.class);
        BeadStorageService storage = mock(BeadStorageService.class);
        LegacyUser user = new LegacyUser(7L, "user@example.com", "s", "h", false);
        when(auth.authenticatedUser("valid")).thenReturn(Optional.of(user));
        when(storage.listPatterns(7L)).thenReturn(List.of());
        when(storage.saveImage(eq(7L), eq("fox.png"), any(byte[].class), eq(32), eq(32)))
            .thenReturn(new ImageSummary("img-1", "fox.png", "image/png", 32, 32, 128, 1000L, "/api/poc/bead/images/img-1/content"));

        BeadStorageController controller = new BeadStorageController(auth, storage);
        assertThat(controller.listPatterns("valid").getStatusCode()).isEqualTo(HttpStatus.OK);

        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/poc/bead/images");
        request.setScheme("https");
        request.addHeader("Host", "cry4offer.fun");
        request.addHeader("Origin", "https://cry4offer.fun");
        MockMultipartFile file = new MockMultipartFile("file", "fox.png", "image/png", new byte[] { 1, 2, 3 });

        var uploaded = controller.uploadImage("valid", file, "fox.png", 32, 32, request);
        assertThat(uploaded.getStatusCode()).isEqualTo(HttpStatus.CREATED);
    }
}
