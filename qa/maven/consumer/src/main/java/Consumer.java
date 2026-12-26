import com.firma.Probe;
import org.slf4j.Logger;

public class Consumer {
    public static void main(String[] args) {
        if (!Probe.version().equals("@VERSION@")) {
            throw new IllegalStateException("Unexpected version: " + Probe.version());
        }
        System.out.println("DEPOT_OK " + Probe.version() + " " + Logger.class.getName());
    }
}
