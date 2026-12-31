package dev.jarbor.identity;

import java.util.List;

/** Repository facts for a permission decision. No connection or credential data crosses this boundary. */
public interface PermissionTargets {
    enum Kind { LOCAL, REMOTE, VIRTUAL }
    enum Restriction { NONE, DISABLED, FILTERED, INTERNAL }
    record Target(String key,Kind kind,List<String> members,Restriction restriction,
                  boolean acceptsVersion,boolean protectedRelease){
        public Target { members=List.copyOf(members); }
        boolean local(){return kind==Kind.LOCAL;}
        boolean virtual(){return kind==Kind.VIRTUAL;}
    }

    Target resolve(String key,String path);
    Kind lockForRule(String key);
    void lockForToken(String key);
}
