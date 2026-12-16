package es.javimanza.cargadores;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Envoltorio Android de la web https://baresy.github.io/cargadores/
 * La web se carga siempre en vivo (los cambios en la web llegan sin reinstalar).
 * Añade un puente "Android" para abrir otras apps directamente y listar las instaladas.
 */
public class MainActivity extends Activity {

    private static final String URL_APP = "https://baresy.github.io/cargadores/";
    private static final String HOST_APP = "baresy.github.io";
    private static final int PERMISO_UBICACION = 1;
    private static final int PERMISO_BLUETOOTH = 2;
    private boolean obdPendiente = false;

    private WebView web;
    private GeolocationPermissions.Callback geoCallback;
    private String geoOrigin;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setGeolocationEnabled(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " CargadoresApp/1");

        web.addJavascriptInterface(new Puente(), "Android");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri uri = req.getUrl();
                // Las páginas de la propia app se quedan dentro; todo lo demás se abre fuera
                if (HOST_APP.equals(uri.getHost()) && uri.getPath() != null && uri.getPath().startsWith("/cargadores")) {
                    return false;
                }
                abrirFuera(uri.toString());
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                    callback.invoke(origin, true, false);
                } else {
                    geoOrigin = origin;
                    geoCallback = callback;
                    requestPermissions(new String[]{
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION}, PERMISO_UBICACION);
                }
            }
        });

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(URL_APP);
    }

    /** Lee la batería por OBD y devuelve el resultado a la web: window.onBateriaObd(soc, error) */
    private void leerObd() {
        List<String> faltan = new ArrayList<>();
        for (String p : ObdBle.permisosNecesarios())
            if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) faltan.add(p);
        if (!faltan.isEmpty()) {
            obdPendiente = true;
            requestPermissions(faltan.toArray(new String[0]), PERMISO_BLUETOOTH);
            return;
        }
        new ObdBle(this).leer(new ObdBle.Resultado() {
            @Override public void ok(double soc) { aWeb(String.valueOf(soc), null); }
            @Override public void error(String m) { aWeb("null", m); }
        });
    }

    /** Una consulta de estado a REVE. Devuelve {status, upd} o {error, msg}. */
    private JSONObject consultaEstado(String id, String clave) {
        JSONObject r = new JSONObject();
        java.net.HttpURLConnection c = null;
        try {
            String enc = java.net.URLEncoder.encode(id, "UTF-8").replace("+", "%20").replace("*", "%2A");
            c = (java.net.HttpURLConnection) new java.net.URL(
                    "https://www.mapareve.es/api/external/v1/evses/" + enc + "/status").openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(15000);
            c.setRequestProperty("x-api-key", clave);   // REVE exige el nombre en minúsculas
            c.setRequestProperty("Accept", "application/json");
            c.setRequestProperty("User-Agent", "curl/8.5.0");
            int code = c.getResponseCode();
            java.io.InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream();
            String body = "";
            if (in != null) {
                java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[4096]; int n;
                while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                body = bo.toString("UTF-8");
            }
            if (code == 200) {
                try {
                    JSONObject j = new JSONObject(body);
                    r.put("status", j.optString("status"));
                    r.put("upd", j.optString("last_status_updated"));
                } catch (Exception e) {
                    r.put("error", 200).put("msg", "respuesta no JSON: " + body.substring(0, Math.min(120, body.length())));
                }
            } else {
                r.put("error", code).put("msg", body.substring(0, Math.min(160, body.length())));
            }
        } catch (Exception e) {
            try { r.put("error", 0).put("msg", e.getClass().getSimpleName() + ": " + e.getMessage()); } catch (Exception ignored) { }
        } finally {
            if (c != null) c.disconnect();
        }
        return r;
    }

    private void aWeb(String valor, String error) {
        String err = error == null ? "null" : JSONObject.quote(error);
        runOnUiThread(() -> web.evaluateJavascript(
                "window.onBateriaObd && window.onBateriaObd(" + valor + "," + err + ")", null));
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        if (code == PERMISO_BLUETOOTH) {
            boolean ok = results.length > 0;
            for (int r : results) ok &= r == PackageManager.PERMISSION_GRANTED;
            if (obdPendiente) {
                obdPendiente = false;
                if (ok) leerObd(); else aWeb("null", "Sin permiso de Bluetooth no puedo leer el OBD");
            }
            return;
        }
        if (code == PERMISO_UBICACION && geoCallback != null) {
            boolean ok = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
            geoCallback.invoke(geoOrigin, ok, false);
            geoCallback = null;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    private void abrirFuera(String url) {
        try {
            Intent i;
            if (url.startsWith("intent:")) {
                i = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
            } else {
                i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            }
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (Exception e) {
            Toast.makeText(this, "No se pudo abrir", Toast.LENGTH_SHORT).show();
        }
    }

    /** Funciones que la web puede llamar como window.Android.xxx() */
    private class Puente {

        /** Abre una app instalada como si pulsaras su icono. Si no está, abre su ficha en Play Store. */
        @JavascriptInterface
        public boolean abrirApp(String paquete) {
            if (paquete == null || paquete.isEmpty()) return false;
            Intent i = getPackageManager().getLaunchIntentForPackage(paquete);
            try {
                if (i != null) {
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                    return true;
                }
                Intent play = new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + paquete));
                play.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(play);
            } catch (ActivityNotFoundException e) {
                abrirFuera("https://play.google.com/store/apps/details?id=" + paquete);
            }
            return false;
        }

        /** Lista de apps instaladas (nombre y paquete) en JSON, ordenada por nombre. */
        @JavascriptInterface
        public String appsInstaladas() {
            PackageManager pm = getPackageManager();
            Intent main = new Intent(Intent.ACTION_MAIN);
            main.addCategory(Intent.CATEGORY_LAUNCHER);
            List<ResolveInfo> lista = pm.queryIntentActivities(main, 0);
            List<String[]> apps = new ArrayList<>();
            for (ResolveInfo r : lista) {
                String pkg = r.activityInfo.packageName;
                if (pkg.equals(getPackageName())) continue;
                apps.add(new String[]{String.valueOf(r.loadLabel(pm)), pkg});
            }
            Collections.sort(apps, (a, b) -> a[0].compareToIgnoreCase(b[0]));
            JSONArray arr = new JSONArray();
            try {
                String ultimo = "";
                for (String[] a : apps) {
                    if (a[1].equals(ultimo)) continue;
                    ultimo = a[1];
                    JSONObject o = new JSONObject();
                    o.put("nombre", a[0]);
                    o.put("pkg", a[1]);
                    arr.put(o);
                }
            } catch (Exception ignored) { }
            return arr.toString();
        }

        /**
         * Consulta en REVE el estado de varios puntos de recarga (libre, cargando, averiado…).
         * Se hace desde aquí porque la API de REVE no admite llamadas desde páginas web.
         * Respuesta: window.onEstadoReve(reqId, {evse_id: {status, upd} | {error}})
         */
        @JavascriptInterface
        public void estadoReve(String idsJson, String clave, String reqId) {
            new Thread(() -> {
                JSONObject out = new JSONObject();
                try {
                    JSONArray ids = new JSONArray(idsJson);
                    int n = Math.min(ids.length(), 12);
                    java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(4);
                    java.util.List<java.util.concurrent.Future<JSONObject>> fs = new java.util.ArrayList<>();
                    for (int i = 0; i < n; i++) {
                        final String id = ids.getString(i);
                        fs.add(pool.submit(() -> consultaEstado(id, clave.trim())));
                    }
                    for (int i = 0; i < n; i++) {
                        JSONObject r;
                        try { r = fs.get(i).get(25, java.util.concurrent.TimeUnit.SECONDS); }
                        catch (Exception e) { r = new JSONObject().put("error", 0).put("msg", "tiempo agotado"); }
                        out.put(ids.getString(i), r);
                    }
                    pool.shutdownNow();
                } catch (Exception ignored) { }
                final String js = "window.onEstadoReve && window.onEstadoReve(" + JSONObject.quote(reqId) + "," + out + ")";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            }).start();
        }

        /** Empieza a leer la batería por OBD; la respuesta llega a window.onBateriaObd */
        @JavascriptInterface
        public void leerBateria() {
            runOnUiThread(MainActivity.this::leerObd);
        }

        @JavascriptInterface
        public String version() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "";
            }
        }
    }
}
