package es.javimanza.cargadores;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanResult;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * Lee el % de batería del Toyota bZ4X (2026) con un lector OBD Bluetooth LE (Vgate iCar Pro 2S).
 *
 * Comandos sacados del registro de Car Scanner:
 *   ATSP6 · ATSH DA5AE0 · ATSP7   → bus CAN de 29 bits, ECU de la batería (respuesta 18DAE05A)
 *   22F45B                        → respuesta "62F45B xx": SoC = xx / 2,55  (0xDA = 218 → 85,49 %)
 */
@SuppressLint("MissingPermission")
public class ObdBle {

    public interface Resultado {
        void ok(double soc);
        void error(String mensaje);
    }

    private static final UUID CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    private static final String[] COMANDOS = {
            "ATZ", "ATE0", "ATL0", "ATS0", "ATH1", "ATAT1",
            "ATSP6", "ATSHDA5AE0", "ATSP7", "22F45B"
    };
    private static final String[] NOMBRES = {"vlink", "icar", "vgate", "obd", "vlinker", "elm"};

    private final Context ctx;
    private final Handler h = new Handler(Looper.getMainLooper());
    private final SharedPreferences prefs;
    private Resultado res;
    private BluetoothAdapter adapter;
    private BluetoothLeScanner scanner;
    private BluetoothGatt gatt;
    private BluetoothGattCharacteristic chEscribir, chLeer;
    private final StringBuilder buffer = new StringBuilder();
    private int paso = 0, reintentos = 0;
    private boolean terminado = false, escaneando = false;

    public ObdBle(Context ctx) {
        this.ctx = ctx.getApplicationContext();
        this.prefs = ctx.getSharedPreferences("obd", Context.MODE_PRIVATE);
    }

    public void leer(Resultado r) {
        this.res = r;
        BluetoothManager bm = (BluetoothManager) ctx.getSystemService(Context.BLUETOOTH_SERVICE);
        adapter = bm != null ? bm.getAdapter() : null;
        if (adapter == null) { fallo("Este móvil no tiene Bluetooth"); return; }
        if (!adapter.isEnabled()) { fallo("Activa el Bluetooth del móvil"); return; }
        h.postDelayed(() -> fallo("El lector no responde. ¿Está el coche encendido y Car Scanner cerrado?"), 30000);

        String guardado = prefs.getString("mac", null);
        if (guardado != null) {
            conectar(adapter.getRemoteDevice(guardado));
        } else {
            escanear();
        }
    }

    // ---------- Buscar el lector ----------
    private final ScanCallback scanCb = new ScanCallback() {
        @Override public void onScanResult(int type, ScanResult r) {
            BluetoothDevice d = r.getDevice();
            String n = r.getScanRecord() != null ? r.getScanRecord().getDeviceName() : null;
            if (n == null) n = d.getName();
            if (n == null) return;
            String ln = n.toLowerCase(Locale.ROOT);
            for (String x : NOMBRES) {
                if (ln.contains(x)) { pararEscaneo(); conectar(d); return; }
            }
        }
        @Override public void onScanFailed(int code) { fallo("No se pudo buscar el lector (" + code + ")"); }
    };

    private void escanear() {
        scanner = adapter.getBluetoothLeScanner();
        if (scanner == null) { fallo("No se puede buscar por Bluetooth"); return; }
        escaneando = true;
        scanner.startScan(scanCb);
        h.postDelayed(() -> { if (escaneando) { pararEscaneo(); fallo("No encuentro el lector OBD. ¿Está enchufado y el coche encendido?"); } }, 12000);
    }

    private void pararEscaneo() {
        if (escaneando && scanner != null) { try { scanner.stopScan(scanCb); } catch (Exception ignored) { } }
        escaneando = false;
    }

    // ---------- Conexión ----------
    private void conectar(BluetoothDevice d) {
        gatt = d.connectGatt(ctx, false, gattCb, BluetoothDevice.TRANSPORT_LE);
    }

    private final BluetoothGattCallback gattCb = new BluetoothGattCallback() {
        @Override public void onConnectionStateChange(BluetoothGatt g, int status, int state) {
            if (state == BluetoothProfile.STATE_CONNECTED) {
                prefs.edit().putString("mac", g.getDevice().getAddress()).apply();
                h.post(g::discoverServices);
            } else if (state == BluetoothProfile.STATE_DISCONNECTED && !terminado) {
                // Si la dirección guardada ya no vale, se vuelve a buscar el lector
                if (paso == 0 && reintentos == 0) {
                    reintentos++;
                    prefs.edit().remove("mac").apply();
                    cerrarGatt();
                    h.post(ObdBle.this::escanear);
                } else {
                    fallo("Se perdió la conexión con el lector");
                }
            }
        }

        @Override public void onServicesDiscovered(BluetoothGatt g, int status) {
            // Busca en el mismo servicio una característica para escribir y otra que notifique
            for (BluetoothGattService s : g.getServices()) {
                String u = s.getUuid().toString().toLowerCase(Locale.ROOT);
                if (u.startsWith("00001800") || u.startsWith("00001801") || u.startsWith("0000180a")) continue;
                BluetoothGattCharacteristic w = null, n = null;
                for (BluetoothGattCharacteristic c : s.getCharacteristics()) {
                    int p = c.getProperties();
                    if (n == null && (p & (BluetoothGattCharacteristic.PROPERTY_NOTIFY | BluetoothGattCharacteristic.PROPERTY_INDICATE)) != 0) n = c;
                    if (w == null && (p & (BluetoothGattCharacteristic.PROPERTY_WRITE | BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE)) != 0) w = c;
                }
                if (w != null && n != null) { chEscribir = w; chLeer = n; break; }
            }
            if (chEscribir == null) { fallo("El lector no es compatible"); return; }
            g.setCharacteristicNotification(chLeer, true);
            BluetoothGattDescriptor d = chLeer.getDescriptor(CCCD);
            if (d != null) {
                boolean indicate = (chLeer.getProperties() & BluetoothGattCharacteristic.PROPERTY_INDICATE) != 0
                        && (chLeer.getProperties() & BluetoothGattCharacteristic.PROPERTY_NOTIFY) == 0;
                d.setValue(indicate ? BluetoothGattDescriptor.ENABLE_INDICATION_VALUE : BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                g.writeDescriptor(d);
            } else {
                h.postDelayed(ObdBle.this::enviarSiguiente, 300);
            }
        }

        @Override public void onDescriptorWrite(BluetoothGatt g, BluetoothGattDescriptor d, int status) {
            h.postDelayed(ObdBle.this::enviarSiguiente, 300);
        }

        @Override public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c) {
            recibir(c.getValue());
        }

        @Override public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c, byte[] v) {
            recibir(v);
        }
    };

    // ---------- Diálogo con el ELM327 ----------
    private Runnable timeoutCmd;

    private void enviarSiguiente() {
        if (terminado) return;
        if (paso >= COMANDOS.length) return;
        buffer.setLength(0);
        String cmd = COMANDOS[paso] + "\r";
        chEscribir.setValue(cmd.getBytes(StandardCharsets.US_ASCII));
        chEscribir.setWriteType((chEscribir.getProperties() & BluetoothGattCharacteristic.PROPERTY_WRITE) != 0
                ? BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT : BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE);
        gatt.writeCharacteristic(chEscribir);
        if (timeoutCmd != null) h.removeCallbacks(timeoutCmd);
        final int esteP = paso;
        timeoutCmd = () -> { if (paso == esteP && !terminado) procesar(buffer.toString()); };
        h.postDelayed(timeoutCmd, COMANDOS[paso].equals("ATZ") ? 3000 : 4000);
    }

    private void recibir(byte[] v) {
        if (v == null) return;
        String s = new String(v, StandardCharsets.US_ASCII);
        h.post(() -> {
            buffer.append(s);
            if (buffer.indexOf(">") >= 0) {
                if (timeoutCmd != null) h.removeCallbacks(timeoutCmd);
                procesar(buffer.toString());
            }
        });
    }

    private void procesar(String respuesta) {
        if (terminado) return;
        String cmd = COMANDOS[paso];
        if (cmd.equals("22F45B")) {
            String limpio = respuesta.replaceAll("[\\s>]", "").toUpperCase(Locale.ROOT);
            int i = limpio.indexOf("62F45B");
            if (i >= 0 && limpio.length() >= i + 8) {
                try {
                    int raw = Integer.parseInt(limpio.substring(i + 6, i + 8), 16);
                    double soc = Math.round(raw / 2.55 * 100.0) / 100.0;
                    terminar();
                    if (res != null) res.ok(soc);
                    res = null;
                    return;
                } catch (NumberFormatException ignored) { }
            }
            if (reintentos < 2) { reintentos++; h.postDelayed(this::enviarSiguiente, 600); return; }
            fallo(limpio.contains("NODATA") || limpio.isEmpty()
                    ? "El coche no responde. Ponlo en READY e inténtalo otra vez."
                    : "Respuesta no esperada del coche: " + limpio);
            return;
        }
        paso++;
        h.postDelayed(this::enviarSiguiente, 80);
    }

    // ---------- Fin ----------
    private void fallo(String m) {
        if (terminado) return;
        terminar();
        if (res != null) res.error(m);
        res = null;
    }

    private void terminar() {
        terminado = true;
        h.removeCallbacksAndMessages(null);
        pararEscaneo();
        cerrarGatt();
    }

    private void cerrarGatt() {
        if (gatt != null) {
            try { gatt.disconnect(); gatt.close(); } catch (Exception ignored) { }
            gatt = null;
        }
    }

    static List<String> permisosNecesarios() {
        if (android.os.Build.VERSION.SDK_INT >= 31) {
            return Arrays.asList(android.Manifest.permission.BLUETOOTH_SCAN, android.Manifest.permission.BLUETOOTH_CONNECT);
        }
        return Arrays.asList(android.Manifest.permission.ACCESS_FINE_LOCATION);
    }
}
