package dev.jarbor.maven;

import dev.jarbor.identity.Access;
import dev.jarbor.shared.AdminOnly;
import dev.jarbor.shared.JsonInput;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import static dev.jarbor.shared.Inputs.require;

@RestController
class RepositoryPreviewController {
    private final RepositoryPreview preview;

    RepositoryPreviewController(RepositoryPreview preview){this.preview=preview;}

    @AdminOnly
    @PostMapping(value="/api/v1/repositories/preview",consumes="application/json")
    RepositoryPreview.Report preview(@AuthenticationPrincipal Access.User user,HttpServletRequest request) throws IOException {
        user.admin();
        require(request.getQueryString()==null,"Die Vorschau akzeptiert keine URL-Parameter.");
        return preview.compare(user,JsonInput.body(request));
    }
}
