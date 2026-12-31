import java.util.concurrent.ConcurrentHashMap;
import org.springframework.transaction.ConfigurableTransactionManager;
import org.springframework.transaction.TransactionExecution;
import org.springframework.transaction.TransactionExecutionListener;
import com.zaxxer.hikari.HikariDataSource;
import com.zaxxer.hikari.metrics.IMetricsTracker;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.context.ApplicationContextInitializer;
import org.springframework.context.ConfigurableApplicationContext;

/** Only on the QA launcher path. Keep Boot's datasource, configuration and transaction manager intact. */
public final class BenchmarkPool implements ApplicationContextInitializer<ConfigurableApplicationContext>,
        BeanPostProcessor, IMetricsTracker, TransactionExecutionListener {
    private final ConcurrentHashMap<TransactionExecution,Long> started=new ConcurrentHashMap<>();

    @Override public Object postProcessAfterInitialization(Object bean,String name){
        if(bean instanceof ConfigurableTransactionManager tx)tx.addListener(this);
        return bean;
    }
    @Override public void afterBegin(TransactionExecution tx,Throwable failure){
        if(failure==null && tx.isNewTransaction())started.put(tx,System.nanoTime());
    }
    private void finish(TransactionExecution tx){
        var start=started.remove(tx);
        if(start!=null)BenchmarkProbe.transaction(System.nanoTime()-start);
    }
    @Override public void afterCommit(TransactionExecution tx,Throwable failure){finish(tx);}
    @Override public void afterRollback(TransactionExecution tx,Throwable failure){finish(tx);}

    @Override public void initialize(ConfigurableApplicationContext context){
        context.getBeanFactory().addBeanPostProcessor(this);
    }

    @Override public Object postProcessBeforeInitialization(Object bean,String name){
        if(bean instanceof HikariDataSource ds){
            if(ds.getMetricRegistry()!=null || ds.getMetricsTrackerFactory()!=null)
                throw new IllegalStateException("Existing pool instrumentation on "+name);
            ds.setMetricsTrackerFactory((pool,stats)->this);
        }
        return bean;
    }

    // Hikari counts acquisition time including validation and any timeout attempts.
    @Override public void recordConnectionAcquiredNanos(long ns){BenchmarkProbe.acquired(ns);}
    @Override public void recordConnectionUsageMillis(long ms){BenchmarkProbe.returned(ms);}
    @Override public void recordConnectionTimeout(){BenchmarkProbe.timedOut();}
}
