import { useTranslation } from "react-i18next";
const codeDigits = ["7", "2", "9", "4", "", ""];

export default function ToFaktor() {
  const { t } = useTranslation();
  return (
    <div
      className="min-h-screen grid place-items-center px-4"
      style={{
        fontFamily: "Inter, system-ui, sans-serif",
        background: "linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%)",
      }}
    >
      <div className="w-full max-w-[420px]">
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm px-8 py-9">
          <div className="flex flex-col items-center text-center">
            <span className="w-10 h-10 rounded-md bg-slate-900 text-white grid place-items-center text-base" aria-hidden>◧</span>
            <h1 className="mt-3 text-[17px] font-semibold text-slate-900">{t("security.twoFactor.title")}</h1>
            <p className="text-[12px] text-slate-500 mt-1.5 leading-relaxed">
              {t("security.twoFactor.codeSent")} <span className="font-mono">●●●●●●47 89</span>
            </p>
          </div>

          <div className="mt-7 flex justify-center gap-2" data-testid="group-otp-inputs">
            {codeDigits.map((d, i) => (
              <input
                key={i}
                type="text"
                inputMode="numeric"
                maxLength={1}
                defaultValue={d}
                className={`w-11 h-13 text-center text-xl font-mono tabular-nums border rounded-md py-2 focus:outline-none focus:ring-1 focus:ring-slate-900 ${
                  d ? "border-slate-300 text-slate-900 bg-white" : "border-slate-200 text-slate-300 bg-slate-50"
                }`}
                style={{ height: 52 }}
                data-testid={`input-otp-${i}`}
              />
            ))}
          </div>

          <div className="mt-4 text-center text-[12px] text-slate-500">
            {t("adminPages.toFaktor.resendIn")} <span className="font-mono tabular-nums text-slate-700">45</span> {t("adminPages.toFaktor.secondsAbbr")}
          </div>

          <div className="flex items-center gap-3 my-5 text-[11px] text-slate-400 uppercase tracking-wider">
            <div className="flex-1 h-px bg-slate-200" />
            <span>{t("adminPages.toFaktor.or")}</span>
            <div className="flex-1 h-px bg-slate-200" />
          </div>

          <div className="text-center">
            <button className="text-[12px] text-slate-600 hover:text-slate-900 hover:underline" data-testid="link-backup-kode">
              {t("adminPages.toFaktor.useBackupCode")}
            </button>
          </div>

          <button
            type="button"
            className="mt-6 w-full bg-slate-900 hover:bg-black text-white text-sm font-medium rounded-md py-2.5"
            data-testid="btn-bekreft-logg-inn"
          >
            {t("adminPages.toFaktor.confirmAndLogin")}
          </button>
        </div>

        <div className="mt-5 flex items-center justify-between text-[11px] text-slate-500">
          <button className="hover:text-slate-800 hover:underline" data-testid="btn-logg-ut">{t("adminPages.toFaktor.logOut")}</button>
          <button className="hover:text-slate-800 hover:underline flex items-center gap-1" data-testid="btn-hjelp">
            <span>{t("adminPages.toFaktor.help")}</span>
            <span aria-hidden>!</span>
          </button>
        </div>
      </div>
    </div>
  );
}
