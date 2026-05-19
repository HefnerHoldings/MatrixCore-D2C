// Task #2266 — ConfigPanel: lagret konfig + redigerings-form for adminBaseUrl,
// frontSlug, distDir + "Test forbindelse"-knapp.
import { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Info,
  Loader2,
  Save,
  Wifi,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card } from "../../shared/_shell";
import type { DeployConfigResponse, TestResult } from "./types";
import { formatTime } from "./helpers";

interface Props {
  data: DeployConfigResponse;
  testResult: TestResult | null;
  testPending: boolean;
  savePending: boolean;
  onTest: (payload: { adminBaseUrl: string; frontSlug: string }) => void;
  onSave: (payload: { adminBaseUrl: string; frontSlug: string; distDir: string }) => void;
  onResetTestResult: () => void;
}

export function ConfigPanel({
  data,
  testResult,
  testPending,
  savePending,
  onTest,
  onSave,
  onResetTestResult,
}: Props) {
  const cfg = data.config;
  const [adminBaseUrl, setAdminBaseUrl] = useState<string | null>(null);
  const [frontSlug, setFrontSlug] = useState<string | null>(null);
  const [distDir, setDistDir] = useState<string | null>(null);

  const formAdminBaseUrl = adminBaseUrl ?? cfg.adminBaseUrl ?? "";
  const formFrontSlug = frontSlug ?? cfg.frontSlug ?? "royal-tan";
  const formDistDir = distDir ?? cfg.distDir ?? "";

  const dirty = useMemo(
    () =>
      formAdminBaseUrl.trim() !== (cfg.adminBaseUrl ?? "").trim() ||
      formFrontSlug.trim() !== (cfg.frontSlug ?? "").trim() ||
      formDistDir.trim() !== (cfg.distDir ?? "").trim(),
    [formAdminBaseUrl, formFrontSlug, formDistDir, cfg],
  );

  return (
    <>
      <Card
        title="Lagret konfig"
        subtitle="Sannheten i databasen — det storefront-prosessen vil prate med etter neste restart."
      >
        <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs">
          <dt className="text-stone-500">adminBaseUrl</dt>
          <dd className="font-mono text-stone-800" data-testid="text-saved-admin-base-url">
            {cfg.adminBaseUrl || <span className="text-stone-400">— ikke satt —</span>}
          </dd>
          <dt className="text-stone-500">frontSlug</dt>
          <dd className="font-mono text-stone-800" data-testid="text-saved-front-slug">
            {cfg.frontSlug}
          </dd>
          <dt className="text-stone-500">distDir override</dt>
          <dd className="font-mono text-stone-800" data-testid="text-saved-dist-dir">
            {cfg.distDir || <span className="text-stone-400">— bruker default —</span>}
          </dd>
          <dt className="text-stone-500">Sist endret</dt>
          <dd className="text-stone-800" data-testid="text-saved-updated">
            {formatTime(cfg.updatedAt)}
            {cfg.updatedBy && <span className="text-stone-500"> av {cfg.updatedBy}</span>}
          </dd>
          <dt className="text-stone-500">Sist restart bekreftet</dt>
          <dd className="text-stone-800" data-testid="text-saved-last-restart">
            {formatTime(cfg.lastRestartAt)}
            {cfg.lastRestartBy && <span className="text-stone-500"> av {cfg.lastRestartBy}</span>}
          </dd>
        </div>

        {(data.env.STOREFRONT_ADMIN_BASE_URL || data.env.STOREFRONT_FRONT_SLUG) && (
          <div
            className="mt-4 pt-3 border-t border-stone-100 flex items-start gap-2 text-[11px] text-stone-500"
            data-testid="text-env-overrides"
          >
            <Info size={12} className="text-stone-400 mt-0.5" />
            <div>
              Env-variabler er satt på storefront-prosessen (
              {data.env.STOREFRONT_ADMIN_BASE_URL && (
                <code className="font-mono">STOREFRONT_ADMIN_BASE_URL</code>
              )}
              {data.env.STOREFRONT_ADMIN_BASE_URL && data.env.STOREFRONT_FRONT_SLUG && ", "}
              {data.env.STOREFRONT_FRONT_SLUG && (
                <code className="font-mono">STOREFRONT_FRONT_SLUG</code>
              )}
              ) og vil overstyre det som lagres her ved oppstart.
            </div>
          </div>
        )}
      </Card>

      <Card
        title="Endre konfig"
        subtitle="Lagre ny admin-URL eller front-slug. Test først, deretter lagre — deretter restart deploymenten."
      >
        <div className="space-y-4">
          <div>
            <label
              htmlFor="adminBaseUrl"
              className="block text-xs font-medium text-stone-700 mb-1"
            >
              Admin-base-URL
            </label>
            <p className="text-[11px] text-stone-500 mb-2">
              Full https-URL til admin-deploymenten storefront skal prate med. Eks:{" "}
              <code className="font-mono">https://admin.matrixcore.no</code>
            </p>
            <Input
              id="adminBaseUrl"
              type="url"
              value={formAdminBaseUrl}
              onChange={(e) => setAdminBaseUrl(e.target.value)}
              placeholder="https://admin.example.no"
              className="font-mono text-xs"
              data-testid="input-admin-base-url"
            />
          </div>
          <div>
            <label htmlFor="frontSlug" className="block text-xs font-medium text-stone-700 mb-1">
              Front-slug
            </label>
            <p className="text-[11px] text-stone-500 mb-2">
              Hvilken front denne storefront-instansen serverer (sendes som{" "}
              <code className="font-mono">X-Front-Slug</code>). Eks:{" "}
              <code className="font-mono">royal-tan</code>
            </p>
            <Input
              id="frontSlug"
              value={formFrontSlug}
              onChange={(e) => setFrontSlug(e.target.value)}
              placeholder="royal-tan"
              className="font-mono text-xs"
              data-testid="input-front-slug"
            />
          </div>
          <div>
            <label htmlFor="distDir" className="block text-xs font-medium text-stone-700 mb-1">
              Dist-dir override <span className="text-stone-400">(valgfri)</span>
            </label>
            <p className="text-[11px] text-stone-500 mb-2">
              Override av <code className="font-mono">STOREFRONT_DIST_DIR</code>. La stå tom for å
              bruke default ("dist/storefront-royal-tan").
            </p>
            <Input
              id="distDir"
              value={formDistDir}
              onChange={(e) => setDistDir(e.target.value)}
              placeholder="dist/storefront-royal-tan"
              className="font-mono text-xs"
              data-testid="input-dist-dir"
            />
          </div>

          {testResult && (
            <div
              className={`text-xs border p-3 ${
                testResult.ok
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-red-200 bg-red-50 text-red-800"
              }`}
              data-testid="block-test-result"
            >
              <div className="flex items-center gap-2 font-semibold">
                {testResult.ok ? (
                  <CheckCircle2 size={14} className="text-emerald-700" />
                ) : (
                  <AlertCircle size={14} className="text-red-700" />
                )}
                {testResult.ok
                  ? `Tilkobling OK — HTTP ${testResult.status} (${testResult.ms}ms)`
                  : `Test feilet${testResult.status ? ` — HTTP ${testResult.status}` : ""}`}
              </div>
              <div className="mt-1 font-mono text-[10px] break-all">{testResult.url}</div>
              {testResult.error && (
                <div className="mt-1 text-[11px]" data-testid="text-test-error">
                  {testResult.error}
                </div>
              )}
              {testResult.ok && testResult.body !== null && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[10px] uppercase tracking-wide">
                    Vis svar-body
                  </summary>
                  <pre className="mt-1 text-[10px] whitespace-pre-wrap font-mono bg-white/60 p-2">
                    {JSON.stringify(testResult.body, null, 2)}
                  </pre>
                </details>
              )}
            </div>
          )}

          <div className="flex items-center gap-2 pt-3 border-t border-stone-100">
            <Button
              variant="outline"
              onClick={() =>
                onTest({
                  adminBaseUrl: formAdminBaseUrl.trim(),
                  frontSlug: formFrontSlug.trim(),
                })
              }
              disabled={!formAdminBaseUrl.trim() || testPending}
              data-testid="button-test-connection"
            >
              {testPending ? (
                <Loader2 size={14} className="animate-spin mr-2" />
              ) : (
                <Wifi size={14} className="mr-2" />
              )}
              Test forbindelse
            </Button>
            <Button
              onClick={() =>
                onSave({
                  adminBaseUrl: formAdminBaseUrl.trim(),
                  frontSlug: formFrontSlug.trim(),
                  distDir: formDistDir.trim(),
                })
              }
              disabled={!dirty || !formAdminBaseUrl.trim() || savePending}
              className="bg-cyan-700 hover:bg-cyan-800 text-white"
              data-testid="button-save-config"
            >
              {savePending ? (
                <Loader2 size={14} className="animate-spin mr-2" />
              ) : (
                <Save size={14} className="mr-2" />
              )}
              Lagre konfig
            </Button>
            {dirty && (
              <Button
                variant="ghost"
                onClick={() => {
                  setAdminBaseUrl(null);
                  setFrontSlug(null);
                  setDistDir(null);
                  onResetTestResult();
                }}
                disabled={savePending}
                className="text-stone-500"
                data-testid="button-discard-changes"
              >
                Forkast
              </Button>
            )}
          </div>
        </div>
      </Card>
    </>
  );
}
