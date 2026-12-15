package uz.onyx.sklad;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Готова ли сборка к push. Плагин @capacitor/push-notifications при
 * регистрации без Firebase роняет приложение, а Firebase есть только в сборке
 * с google-services.json (app/build.gradle). Плагин google-services кладёт в
 * ресурсы строку google_app_id — по ней и проверяем, не трогая Firebase.
 * Страница (src/components/PushRegistrar.tsx) спрашивает available() первой.
 */
@CapacitorPlugin(name = "OnyxPush")
public class OnyxPushPlugin extends Plugin {

    @PluginMethod
    public void available(PluginCall call) {
        boolean ready;
        try {
            int id = getContext().getResources().getIdentifier("google_app_id", "string", getContext().getPackageName());
            ready = id != 0 && !getContext().getString(id).isEmpty();
        } catch (Exception e) {
            ready = false;
        }
        JSObject result = new JSObject();
        result.put("value", ready);
        call.resolve(result);
    }
}
