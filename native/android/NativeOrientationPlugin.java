package site.lovan.app;

import android.content.pm.ActivityInfo;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativeOrientation")
public class NativeOrientationPlugin extends Plugin {
    private int previousRequestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
    private boolean orientationSaved = false;

    @PluginMethod
    public void lockLandscape(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!orientationSaved) {
                previousRequestedOrientation = getActivity().getRequestedOrientation();
                orientationSaved = true;
            }
            getActivity().setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            call.resolve();
        });
    }

    @PluginMethod
    public void unlock(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (orientationSaved) {
                getActivity().setRequestedOrientation(previousRequestedOrientation);
                orientationSaved = false;
            }
            call.resolve();
        });
    }
}
