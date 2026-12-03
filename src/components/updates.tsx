import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Update } from "@tauri-apps/plugin-updater";
import { Button } from "./ui/button";
import { api, ApiError } from "../lib/api";
import { collaborationMessages } from "../lib/collaboration-i18n";
import { messages, type Locale } from "../lib/i18n";
import { version as webVersion } from "../../package.json";
import { ChevronDown, Download } from "lucide-react";
import { Dialog, Progress } from "@telefonchy/react/primitives";
import {
  Button as KitButton,
  Stepper,
  TelefonchyProvider,
} from "@telefonchy/react";

const serverPhases = [
  "downloading",
  "backing_up",
  "installing",
  "checking_health",
] as const;

const updateDialogCopy = {
  en: {
    view: "View installation progress",
    sending: "Starting installation…",
    reconnecting: "Waiting for the server to reconnect…",
    complete: "Update installed successfully",
    failed: "Installation stopped",
    progress: "Completed installation stages",
    current: "Current stage",
    done: "Completed",
  },
  fa: {
    view: "مشاهدهٔ پیشرفت نصب",
    sending: "در حال شروع نصب…",
    reconnecting: "منتظر برقراری دوبارهٔ ارتباط با سرور…",
    complete: "به‌روزرسانی با موفقیت نصب شد",
    failed: "نصب متوقف شد",
    progress: "مرحله‌های تکمیل‌شدهٔ نصب",
    current: "مرحلهٔ جاری",
    done: "تکمیل شد",
  },
  ar: {
    view: "عرض تقدم التثبيت",
    sending: "جارٍ بدء التثبيت…",
    reconnecting: "في انتظار إعادة الاتصال بالخادم…",
    complete: "تم تثبيت التحديث بنجاح",
    failed: "توقف التثبيت",
    progress: "مراحل التثبيت المكتملة",
    current: "المرحلة الحالية",
    done: "مكتمل",
  },
  "zh-CN": {
    view: "查看安装进度",
    sending: "正在启动安装…",
    reconnecting: "正在等待重新连接服务器…",
    complete: "更新已成功安装",
    failed: "安装已停止",
    progress: "已完成的安装阶段",
    current: "当前阶段",
    done: "已完成",
  },
};
type Job = {
  state: string;
  phase?: string;
  version?: string;
  rolled_back?: boolean;
  backup_ready?: boolean;
  error?: string;
};
type Release = { version: string; url: string; notes: string };
type ServerInfo = {
  current: string;
  available: boolean;
  one_click: boolean;
  release: Release;
};
type NativeInfo = { version: string; platform: string };
type MobileUpdate = {
  android: true;
  version: string;
  body?: string;
  url: string;
};
function denied(error: unknown) {
  return error instanceof ApiError && [401, 403].includes(error.status);
}

export function Updates({
  locale,
  native = false,
  compact = false,
}: {
  locale: Locale;
  native?: boolean;
  compact?: boolean;
}) {
  const t = (key: keyof typeof messages.en) => messages[locale][key];
  const copy = collaborationMessages[locale];
  const [info, setInfo] = useState<ServerInfo>(),
    [client, setClient] = useState<NativeInfo>(),
    [update, setUpdate] = useState<Update | MobileUpdate | null>(),
    [job, setJob] = useState<Job>(),
    [statusKnown, setStatusKnown] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [checked, setChecked] = useState(false),
    [progress, setProgress] = useState(0),
    [showInstall, setShowInstall] = useState(false),
    [targetVersion, setTargetVersion] = useState<string>(),
    [reconnecting, setReconnecting] = useState(false),
    [completedPhases, setCompletedPhases] = useState(0);
  const running = !native && statusKnown && job?.state === "running";
  const complete =
    statusKnown &&
    job?.state === "complete" &&
    (!targetVersion || job.version === targetVersion);
  const phaseIndex = serverPhases.findIndex((phase) => phase === job?.phase);
  const finishedSteps = complete
    ? serverPhases.length
    : phaseIndex >= 0
      ? phaseIndex
      : completedPhases;
  const waitingForFirstStage = finishedSteps === 0 && (running || busy);
  const phaseLabel =
    phaseIndex >= 0
      ? t(`updatePhase_${serverPhases[phaseIndex]}`)
      : job?.phase === "rolling_back"
        ? t("updatePhase_rolling_back")
        : t("upgrading");
  const failureMessage =
    statusKnown && job?.state === "failed"
      ? job.rolled_back
        ? t("updateRolledBack")
        : job.phase === "recovery_required"
          ? t("updateRecovery")
          : copy.updatePreflightFailed
      : "";
  const installCopy = updateDialogCopy[locale];

  useEffect(() => {
    if (phaseIndex >= 0) setCompletedPhases(phaseIndex);
  }, [phaseIndex]);

  async function check() {
    setBusy(true);
    setError("");
    try {
      if (native) {
        if (update instanceof Update) await update.close();
        setUpdate(null);
        setClient(await invoke<NativeInfo>("client_info"));
        const metadata = await invoke<
          (ConstructorParameters<typeof Update>[0] | MobileUpdate) | null
        >("check_client_update");
        setUpdate(
          metadata && "android" in metadata
            ? metadata
            : metadata
              ? new Update(metadata)
              : null,
        );
      } else {
        const [release, status] = await Promise.allSettled([
          api<ServerInfo>("/admin/updates"),
          api<Job>("/admin/updates/status"),
        ]);
        if (release.status === "fulfilled") setInfo(release.value);
        else setInfo(undefined);
        setStatusKnown(status.status === "fulfilled");
        if (status.status === "fulfilled") {
          setJob(status.value);
          setReconnecting(false);
        }
        if (status.status === "rejected") {
          setError(
            denied(status.reason)
              ? "updateForbidden"
              : "updateStatusUnavailable",
          );
        } else if (release.status === "rejected") {
          setError(
            denied(release.reason) ? "updateForbidden" : "updateUnavailable",
          );
        }
      }
      setChecked(true);
    } catch {
      setError("updateUnavailable");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void check();
  }, []);
  useEffect(() => {
    if (!running) return;
    let active = true;
    let reconnectingNow = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const status = await api<Job>("/admin/updates/status");
        if (!active) return;
        reconnectingNow = false;
        setReconnecting(false);
        setJob(status);
        const installed =
          status.state === "complete" ? status.version : undefined;
        if (installed) {
          setInfo((previous) =>
            previous
              ? {
                  ...previous,
                  current: installed,
                  available:
                    previous.available &&
                    previous.release.version !== installed,
                }
              : previous,
          );
        }
        if (status.state !== "running") return;
      } catch (reason) {
        if (!active) return;
        if (denied(reason)) {
          setReconnecting(false);
          setStatusKnown(false);
          setError("updateForbidden");
          return;
        }
        reconnectingNow = true;
        setReconnecting(true);
      }
      timer = setTimeout(poll, reconnectingNow ? 4000 : 2000);
    }
    timer = setTimeout(poll, 2000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [running]);

  async function install() {
    setError("");
    setBusy(true);
    try {
      if (native && update) {
        if ("android" in update) {
          await invoke("open_apk_update", { version: update.version });
          setBusy(false);
        } else {
          await update.downloadAndInstall((event) => {
            if (event.event === "Started") setProgress(0);
            if (event.event === "Progress")
              setProgress((n) => n + event.data.chunkLength);
          });
          await invoke("restart_client");
        }
      } else if (info && statusKnown) {
        setTargetVersion(info.release.version);
        setCompletedPhases(0);
        setJob(undefined);
        setShowInstall(true);
        const result = await api<Job>("/admin/updates", "POST", {
          version: info.release.version,
        });
        setJob(result);
        setBusy(false);
      }
    } catch (reason) {
      if (denied(reason)) {
        setStatusKnown(false);
        setError("updateForbidden");
      } else if (
        reason instanceof ApiError &&
        [400, 409, 422, 503].includes(reason.status)
      ) {
        setStatusKnown(false);
        setError("updateStale");
      } else {
        setError("updateUnavailable");
      }
      setBusy(false);
    }
  }
  const available = native ? !!update : info?.available;
  const content = (
    <>
      <p>
        {t("installedVersion")}:{" "}
        <b dir="ltr">
          {native
            ? client?.version
            : (complete ? job?.version : info?.current) || "—"}
        </b>
      </p>
      <p>{t(native ? "clientUpdateHint" : "serverUpdateHint")}</p>
      {error && <p role="alert">{copy[error] || t("updateUnavailable")}</p>}
      {running && (
        <p role="status">
          {reconnecting ? installCopy.reconnecting : phaseLabel}
        </p>
      )}
      {failureMessage && <p role="alert">{failureMessage}</p>}
      {available && (
        <p>
          {t("newVersion")}:{" "}
          <b dir="ltr">{native ? update?.version : info?.release.version}</b>
        </p>
      )}
      <div className="update-actions">
        {!native && (running || (complete && targetVersion)) && (
          <KitButton variant="Secondary" onClick={() => setShowInstall(true)}>
            {installCopy.view}
          </KitButton>
        )}
        {available && (
          <Button
            onClick={install}
            disabled={
              busy ||
              (!native &&
                (!statusKnown ||
                  !info?.one_click ||
                  running ||
                  job?.phase === "recovery_required"))
            }
          >
            {t(
              native && update && "android" in update
                ? "downloadApk"
                : "installUpdate",
            )}
          </Button>
        )}
        <Button
          variant="outline"
          disabled={busy || running}
          onClick={() => void check()}
        >
          {t("checkUpdates")}
        </Button>
      </div>
      {native && progress > 0 && (
        <p role="status">
          {t("downloading")}: {(progress / 1048576).toFixed(1)} MB
        </p>
      )}
      {checked &&
        !available &&
        !error &&
        !running &&
        job?.state !== "failed" && <p>{t("upToDate")}</p>}
      {!native && info && !info.one_click && (
        <p>
          {t("enableUpgradeService")}{" "}
          <a
            href="https://github.com/sajadjanat/taskorbit/blob/main/docs/UPDATES.md"
            target="_blank"
            rel="noreferrer"
          >
            {t("updateGuide")}
          </a>
        </p>
      )}
    </>
  );
  if (compact)
    return (
      <details className="client-update-disclosure">
        <summary>
          <Download size={16} aria-hidden="true" />
          <span>{t("clientUpdates")}</span>
          <span
            className={
              available ? "update-summary available" : "update-summary"
            }
          >
            {busy ? (
              t("loading")
            ) : available ? (
              <>
                {t("newVersion")} <b dir="ltr">{update?.version}</b>
              </>
            ) : (
              <b dir="ltr">{client?.version || webVersion}</b>
            )}
          </span>
          <ChevronDown size={16} aria-hidden="true" />
        </summary>
        <div className="client-update-content">{content}</div>
      </details>
    );
  return (
    <section className="panel settings-panel update-panel">
      <h2>{t(native ? "clientUpdates" : "serverUpdates")}</h2>
      {content}
      {!native && (
        <Dialog
          open={showInstall}
          onOpenChange={setShowInstall}
          closeLabel={t("close")}
          dismissible={false}
          title={t("serverUpdates")}
          description={
            (job?.version ?? targetVersion) && (
              <>
                <span>{t("newVersion")} </span>
                <bdi>{job?.version ?? targetVersion}</bdi>
              </>
            )
          }
          icon={<Download size={20} />}
          className="server-update-dialog"
          footer={
            complete ? (
              <KitButton onClick={() => location.reload()}>
                {t("reloadApp")}
              </KitButton>
            ) : !running && !busy && error ? (
              <KitButton variant="Secondary" onClick={() => void check()}>
                {t("checkUpdates")}
              </KitButton>
            ) : undefined
          }
        >
          <div className="server-update-progress">
            <p role="status">
              {complete
                ? installCopy.complete
                : running
                  ? phaseLabel
                  : busy
                    ? installCopy.sending
                    : installCopy.failed}
            </p>
            {reconnecting && <p role="status">{installCopy.reconnecting}</p>}
            <Progress
              aria-label={installCopy.progress}
              max={serverPhases.length}
              value={waitingForFirstStage ? undefined : finishedSteps}
              tone={
                complete
                  ? "success"
                  : failureMessage || (!running && error)
                    ? "error"
                    : "brand"
              }
            />
            {(complete || busy || (running && phaseIndex >= 0)) && (
              <TelefonchyProvider locale={locale === "fa" ? "fa" : "en"}>
                <Stepper
                  orientation="vertical"
                  label={t("serverUpdates")}
                  labels={{
                    complete: installCopy.done,
                    current: installCopy.current,
                  }}
                  steps={serverPhases.map((phase) => ({
                    title: t(`updatePhase_${phase}`),
                  }))}
                  current={complete ? serverPhases.length : phaseIndex}
                />
              </TelefonchyProvider>
            )}
            {(failureMessage || (!running && error)) && (
              <p role="alert">
                {failureMessage || copy[error] || t("updateUnavailable")}
              </p>
            )}
          </div>
        </Dialog>
      )}
    </section>
  );
}
export function WebUpdateNotice({ locale }: { locale: Locale }) {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const health = await api<{ version: string }>("/health");
        if (active) setAvailable(health.version !== webVersion);
      } catch {}
    };
    void check();
    const timer = setInterval(check, 60000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  if (!available) return null;
  const t = (key: keyof typeof messages.en) => messages[locale][key];
  return (
    <section className="panel settings-panel" role="status">
      <p>{t("webUpdateReady")}</p>
      <Button
        onClick={() => {
          void navigator.serviceWorker
            ?.getRegistration()
            .then((r) => r?.update());
          location.reload();
        }}
      >
        {t("reloadApp")}
      </Button>
    </section>
  );
}
