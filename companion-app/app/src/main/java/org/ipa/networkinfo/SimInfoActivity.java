package org.ipa.networkinfo;

import android.app.Activity;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.telephony.SubscriptionManager;
import android.telephony.TelephonyManager;

import java.util.Locale;

/**
 * Transparent no-UI Activity that reads SIM card info and returns it as Intent
 * extras so SurveyCTO's launchIntent() callback can consume the values.
 *
 * Reads the SIM that carries mobile data, which on a dual-SIM phone can
 * differ from the default (voice) SIM. Needs no permission: the SIM
 * operator, its name and country, and the data subscription id are readable
 * by any app.
 *
 * Intent action: com.ipa.networkinfo.GET_SIM_INFO
 *
 * Result extras (all strings):
 *   status             — "ok" or "unavailable"
 *   sim_country        — full country name in English, e.g. "Nigeria"
 *   sim_country_iso    — ISO 3166-1 alpha-2 code,  e.g. "NG"
 *   sim_operator_name  — carrier display name,      e.g. "MTN Nigeria Communications Limited"
 *   sim_operator       — MCCMNC string,             e.g. "62130"
 *   sim_source         — "data" (the mobile data SIM) or "default" (Android
 *                        before 7.0, or no data SIM set)
 *   reason             — error reason when status == "unavailable"
 */
public class SimInfoActivity extends Activity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setResult(RESULT_OK, readSimInfo());
        finish();
    }

    private Intent readSimInfo() {
        try {
            TelephonyManager tm =
                    (TelephonyManager) getSystemService(TELEPHONY_SERVICE);
            if (tm == null) {
                return unavailableIntent("no_telephony_service");
            }

            String source = "default";
            int dataSub = dataSubscriptionId();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                    && dataSub != SubscriptionManager.INVALID_SUBSCRIPTION_ID) {
                tm = tm.createForSubscriptionId(dataSub);
                source = "data";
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
            result.putExtra("sim_source",        source);
            return result;

        } catch (SecurityException e) {
            return unavailableIntent("permission_denied");
        } catch (Exception e) {
            return unavailableIntent("read_error");
        }
    }

    /**
     * Subscription that carries mobile data: the one in use right now
     * (Android 11+, can differ from the setting during a call on the other
     * SIM), else the data SIM chosen in settings (Android 7+). Returns
     * INVALID_SUBSCRIPTION_ID before Android 7 or when there is none.
     * Neither call needs a permission, but if a device's system refuses
     * one anyway, the default SIM is read instead of reporting nothing.
     */
    private static int dataSubscriptionId() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                int id = SubscriptionManager.getActiveDataSubscriptionId();
                if (id != SubscriptionManager.INVALID_SUBSCRIPTION_ID) return id;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                return SubscriptionManager.getDefaultDataSubscriptionId();
            }
        } catch (SecurityException e) {
            // fall through to the default SIM
        }
        return SubscriptionManager.INVALID_SUBSCRIPTION_ID;
    }

    private Intent unavailableIntent(String reason) {
        Intent i = new Intent();
        i.putExtra("status", "unavailable");
        i.putExtra("reason", reason);
        return i;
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
