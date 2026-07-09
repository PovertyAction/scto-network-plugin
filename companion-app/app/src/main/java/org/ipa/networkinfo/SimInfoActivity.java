package org.ipa.networkinfo;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.telephony.TelephonyManager;

import java.util.Locale;

/**
 * Transparent no-UI Activity that reads SIM card info and returns it as Intent
 * extras so SurveyCTO's launchIntent() callback can consume the values.
 *
 * Intent action: com.ipa.networkinfo.GET_SIM_INFO
 *
 * Result extras (all strings):
 *   status             — "ok" or "unavailable"
 *   sim_country        — full country name in English, e.g. "Nigeria"
 *   sim_country_iso    — ISO 3166-1 alpha-2 code,  e.g. "NG"
 *   sim_operator_name  — carrier display name,      e.g. "MTN Nigeria Communications Limited"
 *   sim_operator       — MCCMNC string,             e.g. "62130"
 *   reason             — error reason when status == "unavailable"
 */
public class SimInfoActivity extends Activity {

    private static final int REQUEST_PHONE_STATE = 1;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                && checkSelfPermission(Manifest.permission.READ_PHONE_STATE)
                        != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(
                    new String[]{Manifest.permission.READ_PHONE_STATE},
                    REQUEST_PHONE_STATE);
            return;
        }

        returnResult(readSimInfo());
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == REQUEST_PHONE_STATE
                && grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            returnResult(readSimInfo());
        } else {
            returnResult(unavailableIntent("permission_denied"));
        }
    }

    private Intent readSimInfo() {
        try {
            TelephonyManager tm =
                    (TelephonyManager) getSystemService(TELEPHONY_SERVICE);
            if (tm == null) {
                return unavailableIntent("no_telephony_service");
            }

            String isoCode  = safe(tm.getSimCountryIso());
            String opName   = safe(tm.getSimOperatorName());
            String mccMnc   = safe(tm.getSimOperator()); // e.g. "62130"

            String countryName = isoToName(isoCode);
            String countryDisplay = !countryName.isEmpty()
                    ? countryName
                    : isoCode.toUpperCase(Locale.US);

            Intent result = new Intent();
            result.putExtra("status",            "ok");
            result.putExtra("sim_country",       countryDisplay);
            result.putExtra("sim_country_iso",   isoCode.toUpperCase(Locale.US));
            result.putExtra("sim_operator_name", opName);
            result.putExtra("sim_operator",      mccMnc);
            return result;

        } catch (SecurityException e) {
            return unavailableIntent("permission_denied");
        } catch (Exception e) {
            return unavailableIntent("read_error");
        }
    }

    private Intent unavailableIntent(String reason) {
        Intent i = new Intent();
        i.putExtra("status", "unavailable");
        i.putExtra("reason", reason);
        return i;
    }

    private void returnResult(Intent resultIntent) {
        setResult(RESULT_OK, resultIntent);
        finish();
    }

    private static String safe(String s) {
        return s != null ? s : "";
    }

    /** Convert a 2-letter ISO country code to a full English display name. */
    private static String isoToName(String iso) {
        if (iso == null || iso.isEmpty()) return "";
        try {
            return new Locale("", iso).getDisplayCountry(Locale.ENGLISH);
        } catch (Exception e) {
            return "";
        }
    }
}
