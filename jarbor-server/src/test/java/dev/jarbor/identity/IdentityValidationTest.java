package dev.jarbor.identity;

import dev.jarbor.identity.PermissionManagement.NewGroup;
import dev.jarbor.identity.TokenManagement.Grant;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;
import java.util.List;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class IdentityValidationTest {
    private static final ValidatorFactory factory=Validation.buildDefaultValidatorFactory();
    private static final Validator validator=factory.getValidator();

    @AfterAll static void close(){factory.close();}

    @Test void tokenGrantChecksOnlyTheExistingNameRoleAndTimeLimits(){
        assertTrue(validator.validate(new Grant("a","read",null,null,1,null)).isEmpty());
        assertTrue(validator.validate(new Grant("a".repeat(64),"deploy","","",365,"")).isEmpty());
        for(String invalid:new String[]{null,"","  ","a\nb","a".repeat(65)})
            assertFalse(validator.validate(new Grant(invalid,"read",null,null,1,null)).isEmpty());
        for(String invalid:new String[]{null,"","admin","READ","read "})
            assertFalse(validator.validate(new Grant("ci",invalid,null,null,1,null)).isEmpty());
        for(Integer invalid:new Integer[]{null,-1,0,366})
            assertFalse(validator.validate(new Grant("ci","read",null,null,invalid,null)).isEmpty());
    }

    @Test void groupNamesUseExistingBoundariesAndAllowOptionalDescriptions(){
        for(String name:List.of("a_1","2.-","a".repeat(40)))
            assertTrue(validator.validate(new NewGroup(name,null,List.of())).isEmpty());
        for(String name:new String[]{null,"ab","-ab","a b","a/b","a".repeat(41)})
            assertFalse(validator.validate(new NewGroup(name,null,List.of())).isEmpty());
    }
}
