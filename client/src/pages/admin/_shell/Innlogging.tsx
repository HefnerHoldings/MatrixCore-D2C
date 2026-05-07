import { useTranslation } from "react-i18next";
export default function Innlogging() {
  return (
    <div
      className="min-h-screen grid place-items-center px-4"
      style={{
        fontFamily: "Inter, system-ui, sans-serif",
        background: "linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%)",
      }}
    >
      <div className="w-full max-w-[400px]">
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm px-8 py-9">
          <div className="flex flex-col items-center text-center">
            <span className="w-10 h-10 rounded-md bg-slate-900 text-white grid place-items-center text-base" aria-hidden>◧</span>
            <div className="mt-3 text-[15px] font-semibold text-slate-900">Royal Tan</div>
            <div className="text-[12px] text-slate-500 mt-0.5">{t("innlogging:loggInnPaaMatrixcoreAdmin")}</div>
          </div>

          <form className="mt-7 space-y-4">
            <div>
              <label className="text-[12px] font-medium text-slate-700">E-post</label>
              <input
                type="email"
                defaultValue="silje@eksempel.no"
                className="mt-1.5 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-900"
                data-testid="input-epost"
              />
            </div>
            <div>
              <label className="text-[12px] font-medium text-slate-700">Passord</label>
              <input
                type="password"
                defaultValue="passord-passord"
                className="mt-1.5 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-900"
                data-testid="input-passord"
              />
            </div>

            <div className="flex items-center justify-between text-[12px]">
              <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                <input type="checkbox" defaultChecked className="w-3.5 h-3.5 rounded border-slate-300" data-testid="check-husk-meg" />
                <span>Husk meg</span>
              </label>
              <button type="button" className="text-slate-600 hover:text-slate-900 hover:underline" data-testid="link-glemt-passord">Glemt passord?</button>
            </div>

            <button
              type="button"
              className="w-full bg-slate-900 hover:bg-black text-white text-sm font-medium rounded-md py-2.5"
              data-testid="btn-logg-inn"
            >
              Logg inn
            </button>
          </form>

          <div className="flex items-center gap-3 my-5 text-[11px] text-slate-400 uppercase tracking-wider">
            <div className="flex-1 h-px bg-slate-200" />
            <span>eller</span>
            <div className="flex-1 h-px bg-slate-200" />
          </div>

          <div className="space-y-2">
            <button
              type="button"
              className="w-full flex items-center justify-center gap-2 border border-slate-200 hover:bg-slate-50 text-sm text-slate-700 rounded-md py-2"
              data-testid="btn-logg-inn-google"
            >
              <span aria-hidden>◉</span> Logg inn med Google
            </button>
            <button
              type="button"
              className="w-full flex items-center justify-center gap-2 border border-slate-200 hover:bg-slate-50 text-sm text-slate-700 rounded-md py-2"
              data-testid="btn-logg-inn-apple"
            >
              <span aria-hidden>◉</span> Logg inn med Apple
            </button>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between text-[11px] text-slate-500">
          <div className="font-mono">Versjon 4.2.1 — matrixCORE</div>
          <div className="flex gap-4">
            <button className="hover:text-slate-800 hover:underline" data-testid="link-vilkar">{t("innlogging:vilkaar")}</button>
            <button className="hover:text-slate-800 hover:underline" data-testid="link-personvern">Personvern</button>
          </div>
        </div>
      </div>
    </div>
  );
}
