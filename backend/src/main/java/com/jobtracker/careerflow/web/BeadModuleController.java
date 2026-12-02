package com.jobtracker.careerflow.web;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
public class BeadModuleController {
    @GetMapping({"/bead", "/bead/"})
    public ResponseEntity<Void> redirectToHiddenModule() {
        return ResponseEntity.status(HttpStatus.FOUND)
            .header(HttpHeaders.LOCATION, "/#/bead")
            .header("X-Robots-Tag", "noindex, nofollow")
            .cacheControl(CacheControl.noStore())
            .build();
    }
}
