import React, { useState, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@workspace/replit-auth-web";
import { useDropzone } from "react-dropzone";
import { motion, AnimatePresence } from "framer-motion";
import { UploadCloud, Link as LinkIcon, ArrowRight, CheckCircle2, Zap, Brain, Cpu, AlertTriangle, RefreshCw, FileUp, Pencil, FileWarning } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { useUploadContent, useRunSimulation, useGetGpuStatus } from "@/hooks/use-api-facade";
import { useToast } from "@/hooks/use-toast";
import { UploadContentBodyContentType } from "@workspace/api-client-react";
import { FailureCard } from "@/components/FailureCard";
import { isTransientFailure, type FailureReason } from "@/lib/failureMessages";
import { csrfFetch } from "@/lib/csrfFetch";

const BASE = (import.meta.env.BASE_URL as string)?.replace(/\/$/, "") ?? "";

function detectUrlContentType(url: string): UploadContentBodyContentType {
  const lower = url.toLowerCase();
  if (
    /tiktok\.com|youtube\.com|youtu\.be|vimeo\.com|instagram\.com\/reel|twitter\.com\/.*\/video|x\.com\/.*\/video|facebook\.com\/.*\/videos\/|facebook\.com\/reel\/|fb\.watch\//.test(
      lower,
    )
  ) {
    return UploadContentBodyContentType.video;
  }
  if (/\.(mp4|mov|avi|webm|mkv)(\?|$)/.test(lower)) return UploadContentBodyContentType.video;
  if (/\.(mp3|wav|ogg|flac|aac)(\?|$)/.test(lower)) return UploadContentBodyContentType.audio;
  if (/\.(jpg|jpeg|png|gif|webp|svg|bmp)(\?|$)/.test(lower)) return UploadContentBodyContentType.image;
  if (/\.(txt|md|pdf|docx?)(\?|$)/.test(lower)) return UploadContentBodyContentType.text;
  return UploadContentBodyContentType.text;
}

// Friendly messages emitted by the backend's mapYtDlpError() and the URL
// prefetch wrapper (see artifacts/api-server/src/lib/socialVideoExtractor.ts
// and artifacts/api-server/src/routes/simulate.ts). We match these so the
// dedicated "couldn't fetch video" UI only shows for actual link-fetch
// failures, not unrelated downstream simulation errors.
const VIDEO_FETCH_ERROR_SIGNALS: RegExp[] = [
  /couldn't fetch this video/i,
  /100mb cap/i,
  /private or requires sign-in/i,
  /unavailable or has been removed/i,
  /geo-blocked/i,
  /supported video platform/i,
  /resolved video url failed safety checks/i,
  /timed out while resolving the video link/i,
];

function isVideoFetchErrorMessage(msg: string): boolean {
  return VIDEO_FETCH_ERROR_SIGNALS.some((re) => re.test(msg));
}

interface SseEvent {
  status?: string;
  progress?: number;
  currentStep?: string | null;
  result?: unknown;
  error?: string;
  failureReason?: FailureReason | string | null;
}

interface SimulationFailure {
  failureReason: FailureReason | string;
  rawMessage: string;
  /** Set when the failed sim id is known so the retry endpoint can target it. */
  failedSimulationId: string | null;
}

export default function Simulate() {
  const [, setLocation] = useLocation();
  const { isAuthenticated } = useAuth();
  const { toast } = useToast();

  const requiresSignIn = !isAuthenticated;

  const [inputType, setInputType] = useState<"file" | "url">("file");
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");

  const [step, setStep] = useState<
    "input" | "uploading" | "simulating" | "transientRetry" | "videoLinkError" | "fileError" | "failure"
  >("input");
  const [simulationId, setSimulationId] = useState<string | null>(null);
  const [sseStatus, setSseStatus] = useState<SseEvent>({});
  const [videoLinkError, setVideoLinkError] = useState<{ message: string; attemptedUrl: string } | null>(null);
  const [fileError, setFileError] = useState<{ message: string; fileName: string; fileSize: number } | null>(null);
  const [simulationFailure, setSimulationFailure] = useState<SimulationFailure | null>(null);
  const [retrying, setRetrying] = useState(false);
  const videoUrlAttemptRef = useRef<string | null>(null);
  const fileAttemptRef = useRef<{ name: string; size: number } | null>(null);
  // True once we've already auto-retried the current attempt — guarantees at
  // most one silent retry per user-initiated run, even if the SSE reconnects
  // mid-stream and re-fires the failed event.
  const autoRetryAttemptedRef = useRef(false);
  const esRef = useRef<EventSource | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const uploadMutation = useUploadContent();
  const runMutation = useRunSimulation();
  const { data: gpuStatus } = useGetGpuStatus({});

  // When the Result page redirects after kicking off a retry, we land on
  // /simulate?retry=<newSimId> — pick up that id, jump straight to the
  // streaming progress UI, and strip the query param so a refresh doesn't
  // re-attach to a stale id.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const retryId = sp.get("retry");
    if (retryId) {
      setSimulationId(retryId);
      setStep("simulating");
      setSseStatus({});
      autoRetryAttemptedRef.current = true; // already retried once via the endpoint
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  // Forward declare for use inside callbacks below.
  const handleSimulationFailureRef = useRef<((data: SseEvent, simId: string) => void) | null>(null);

  const startPolling = React.useCallback((simId: string) => {
    if (pollRef.current) return;
    pollRef.current = setInterval(async () => {
      try {
        const resp = await fetch(`${BASE}/api/simulations/${simId}/status`);
        if (!resp.ok) return;
        const data: SseEvent = (await resp.json()) as SseEvent;
        setSseStatus(data);
        if (data.status === "completed") {
          clearInterval(pollRef.current!);
          pollRef.current = null;
          setTimeout(() => setLocation(`/results/${simId}`), 800);
        } else if (data.status === "failed") {
          clearInterval(pollRef.current!);
          pollRef.current = null;
          handleSimulationFailureRef.current?.(data, simId);
        }
      } catch {
        /* keep polling */
      }
    }, 3000);
  }, [setLocation]);

  useEffect(() => {
    if (!simulationId || step !== "simulating") return;
    const es = new EventSource(`${BASE}/api/simulations/${simulationId}/stream`);
    esRef.current = es;

    es.onmessage = (evt: MessageEvent<string>) => {
      const data: SseEvent = JSON.parse(evt.data);
      setSseStatus(data);
      if (data.status === "completed") {
        es.close();
        if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
        setTimeout(() => setLocation(`/results/${simulationId}`), 800);
      } else if (data.status === "failed") {
        es.close();
        if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
        handleSimulationFailureRef.current?.(data, simulationId);
      }
    };

    es.onerror = () => {
      es.close();
      startPolling(simulationId);
    };

    return () => {
      es.close();
      esRef.current = null;
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    };
  }, [simulationId, step, setLocation, toast, startPolling]);

  // POST /api/simulations/:id/retry — fires a fresh pipeline run against the
  // same upload and streams into the new sim id. Returns null if the call
  // fails (caller falls back to surfacing the failure card).
  const retryFailedSimulation = React.useCallback(async (failedSimId: string): Promise<string | null> => {
    try {
      const res = await csrfFetch(`${BASE}/api/simulations/${failedSimId}/retry`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { simulationId?: string };
      return data.simulationId ?? null;
    } catch {
      return null;
    }
  }, []);

  // Failure handler shared by the SSE listener and the polling fallback.
  // Decides between the dedicated link/file error UIs and the new generic
  // failure card, and triggers at most one silent retry for transient
  // (cold-start) failures.
  const handleSimulationFailure = React.useCallback(
    (data: SseEvent, failedSimId: string) => {
      const errMsg = data.error ?? "An unknown error occurred";
      const reason = (data.failureReason as FailureReason | undefined) ?? "unknown";
      const attempted = videoUrlAttemptRef.current;
      const fileAttempt = fileAttemptRef.current;

      // Existing dedicated UIs win over the generic card — they have
      // upload-specific guidance ("trim the clip", "make sure the post is
      // public", etc.) the user needs to fix the input.
      if (attempted && isVideoFetchErrorMessage(errMsg)) {
        setStep("videoLinkError");
        setVideoLinkError({ message: errMsg, attemptedUrl: attempted });
        return;
      }
      if (fileAttempt && reason === "upload_invalid") {
        setStep("fileError");
        setFileError({ message: errMsg, fileName: fileAttempt.name, fileSize: fileAttempt.size });
        return;
      }

      // Silent single auto-retry for transient cold-start hiccups.
      if (isTransientFailure(reason) && !autoRetryAttemptedRef.current) {
        autoRetryAttemptedRef.current = true;
        setStep("transientRetry");
        // Small delay so a thundering herd of retries can't pile on right
        // at the moment Modal is warming up.
        setTimeout(async () => {
          const newSimId = await retryFailedSimulation(failedSimId);
          if (newSimId) {
            setSimulationId(newSimId);
            setStep("simulating");
            setSseStatus({});
          } else {
            // Retry endpoint itself failed — fall through to the failure card.
            setSimulationFailure({
              failureReason: reason,
              rawMessage: errMsg,
              failedSimulationId: failedSimId,
            });
            setStep("failure");
          }
        }, 1500);
        return;
      }

      setSimulationFailure({
        failureReason: reason,
        rawMessage: errMsg,
        failedSimulationId: failedSimId,
      });
      setStep("failure");
    },
    [retryFailedSimulation],
  );

  // Keep the ref in sync so the SSE/poll callbacks (declared above) always
  // call the latest version of the handler with the freshest closure state.
  useEffect(() => {
    handleSimulationFailureRef.current = handleSimulationFailure;
  }, [handleSimulationFailure]);

  const handleManualRetry = React.useCallback(async () => {
    if (!simulationFailure) return;
    setRetrying(true);
    try {
      // If we know the failed sim id, hit the retry endpoint; otherwise the
      // failure happened pre-/simulate (e.g. inside upload) so just re-run
      // the input flow with the current file/url state.
      if (simulationFailure.failedSimulationId) {
        const newSimId = await retryFailedSimulation(simulationFailure.failedSimulationId);
        if (newSimId) {
          autoRetryAttemptedRef.current = false;
          setSimulationFailure(null);
          setSimulationId(newSimId);
          setSseStatus({});
          setStep("simulating");
          return;
        }
        toast({
          title: "Couldn't retry",
          description: "We couldn't kick off a retry — try the upload again from scratch.",
          variant: "destructive",
        });
        setStep("input");
        setSimulationFailure(null);
      } else {
        setSimulationFailure(null);
        await handleStart();
      }
    } finally {
      setRetrying(false);
    }
    // handleStart is defined below; intentionally not in deps (stable closure
    // via state already captures what it needs).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simulationFailure, retryFailedSimulation, toast]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: (acceptedFiles) => setFile(acceptedFiles[0]),
    accept: {
      "image/*": [".jpeg", ".jpg", ".png", ".webp"],
      "video/*": [".mp4", ".mov", ".webm"],
    },
    maxFiles: 1,
  });

  const handleStart = async () => {
    if (requiresSignIn) {
      toast({
        title: "Sign in required",
        description: "Please sign in to run a free neural review on your own ad.",
        variant: "destructive",
      });
      return;
    }
    if (inputType === "file" && !file) return;
    if (inputType === "url" && !url) return;

    setStep("uploading");
    setVideoLinkError(null);
    setFileError(null);
    setSimulationFailure(null);
    autoRetryAttemptedRef.current = false;

    const isVideoUrlAttempt =
      inputType === "url" && detectUrlContentType(url) === UploadContentBodyContentType.video;
    const attemptedUrl = url;
    videoUrlAttemptRef.current = isVideoUrlAttempt ? attemptedUrl : null;
    fileAttemptRef.current =
      inputType === "file" && file ? { name: file.name, size: file.size } : null;

    try {
      let uploadId = "";
      if (inputType === "file" && file) {
        const ctype = file.type.startsWith("video") ? "video" : "image";
        const res = await uploadMutation.mutateAsync({ data: { file, contentType: ctype } });
        uploadId = res.uploadId;
      } else {
        const urlContentType = detectUrlContentType(url);
        const res = await uploadMutation.mutateAsync({ data: { url, contentType: urlContentType } });
        uploadId = res.uploadId;
      }

      setStep("simulating");
      const simRes = await runMutation.mutateAsync({ data: { uploadId } });
      setSimulationId(simRes.simulationId);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to start simulation";
      if (isVideoUrlAttempt && isVideoFetchErrorMessage(message)) {
        setStep("videoLinkError");
        setVideoLinkError({ message, attemptedUrl });
      } else if (inputType === "file" && file) {
        setStep("fileError");
        setFileError({ message, fileName: file.name, fileSize: file.size });
      } else {
        setStep("input");
        toast({ title: "Error", description: message, variant: "destructive" });
      }
    }
  };

  const handleEditLink = () => {
    setVideoLinkError(null);
    setInputType("url");
    setStep("input");
  };

  const handleSwitchToFile = () => {
    setVideoLinkError(null);
    setInputType("file");
    setStep("input");
  };

  const handlePickDifferentFile = () => {
    setFileError(null);
    setFile(null);
    setInputType("file");
    setStep("input");
  };

  const handleSwitchToLink = () => {
    setFileError(null);
    setInputType("url");
    setStep("input");
  };

  return (
    <div className="flex-1 w-full max-w-4xl mx-auto px-4 py-12 sm:px-6 lg:px-8 flex flex-col justify-center min-h-[calc(100vh-4rem)]">
      {requiresSignIn && (
        <div className="mb-8 p-4 bg-accent/10 border border-accent/20 rounded-xl flex items-start gap-3">
          <Zap className="w-5 h-5 text-accent shrink-0 mt-0.5" />
          <div className="flex-1">
            <h3 className="text-white font-medium">Sign in to run a free review</h3>
            <p className="text-sm text-accent-foreground/80">
              Free neural reviews on your own ads with real GPU inference — sign in to upload your
              video or image. Paid Veo 3 improvements unlock with credit packs.
            </p>
          </div>
        </div>
      )}

      <div className="text-center mb-10">
        <h1 className="text-4xl font-display font-bold text-white mb-3">Review Your Ad</h1>
        <p className="text-muted-foreground text-lg max-w-2xl mx-auto">
          Free neural review of your video or visual ad. Upgrade with credits to generate Veo 3
          improvement variants and run live A/B tests.
        </p>
      </div>

      <Card className="overflow-hidden border-white/10 bg-white/5 backdrop-blur-xl shadow-2xl relative">
        <AnimatePresence mode="wait">
          {step === "input" && (
            <motion.div
              key="single-input"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, y: -20 }}
              className="p-8 sm:p-12"
            >
              <div className="flex bg-black/40 p-1 rounded-xl mb-8 w-max mx-auto border border-white/5">
                <button
                  onClick={() => setInputType("file")}
                  className={cn(
                    "px-6 py-2 rounded-lg text-sm font-medium transition-all",
                    inputType === "file" ? "bg-white/10 text-white shadow-sm" : "text-muted-foreground hover:text-white",
                  )}
                >
                  Upload File
                </button>
                <button
                  onClick={() => setInputType("url")}
                  className={cn(
                    "px-6 py-2 rounded-lg text-sm font-medium transition-all",
                    inputType === "url" ? "bg-white/10 text-white shadow-sm" : "text-muted-foreground hover:text-white",
                  )}
                >
                  Paste URL
                </button>
              </div>

              {inputType === "file" ? (
                <div
                  {...getRootProps()}
                  className={cn(
                    "border-2 border-dashed rounded-2xl p-12 text-center cursor-pointer transition-all duration-300",
                    isDragActive ? "border-primary bg-primary/5" : "border-white/20 hover:border-primary/50 hover:bg-white/5",
                    file ? "border-solid border-primary/50 bg-primary/5" : "",
                  )}
                >
                  <input {...getInputProps()} />
                  {file ? (
                    <div className="flex flex-col items-center">
                      <CheckCircle2 className="w-12 h-12 text-primary mb-4" />
                      <p className="text-lg font-medium text-white">{file.name}</p>
                      <p className="text-sm text-muted-foreground mt-1">
                        {(file.size / 1024 / 1024).toFixed(2)} MB
                      </p>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="mt-4"
                        onClick={(e) => { e.stopPropagation(); setFile(null); }}
                      >
                        Remove File
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center">
                      <div className="w-16 h-16 bg-white/5 rounded-full flex items-center justify-center mb-6">
                        <UploadCloud className="w-8 h-8 text-muted-foreground" />
                      </div>
                      <p className="text-xl font-medium text-white mb-2">
                        {isDragActive ? "Drop content here" : "Drag & drop your ad here"}
                      </p>
                      <p className="text-sm text-muted-foreground mb-6">
                        Supports MP4, MOV, JPG, PNG (Max 100MB)
                      </p>
                      <Button variant="secondary" className="pointer-events-none">
                        Browse Files
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="max-w-xl mx-auto space-y-4 py-8">
                  <div className="relative">
                    <LinkIcon className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground w-5 h-5" />
                    <Input
                      placeholder="https://tiktok.com/... or https://instagram.com/..."
                      className="pl-12 h-14 bg-black/20 border-white/20 text-lg rounded-xl focus-visible:ring-primary/50"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                    />
                  </div>
                  <p className="text-sm text-muted-foreground text-center">
                    Paste a link to a public social-media post or hosted video.
                  </p>
                </div>
              )}

              <div className="mt-10 flex justify-center border-t border-white/5 pt-8">
                <Button
                  size="lg"
                  onClick={handleStart}
                  disabled={inputType === "file" ? !file : !url}
                  className="h-14 px-10 text-lg font-semibold rounded-xl bg-gradient-to-r from-primary to-accent hover:from-primary/90 hover:to-accent/90 shadow-lg shadow-primary/25 border-0 text-white"
                >
                  Run Free Review <ArrowRight className="ml-2 w-5 h-5" />
                </Button>
              </div>
            </motion.div>
          )}

          {step === "videoLinkError" && videoLinkError && (
            <motion.div
              key="video-link-error"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, y: -20 }}
              className="p-8 sm:p-12"
            >
              <div className="max-w-xl mx-auto text-center">
                <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-destructive/10 border border-destructive/30 flex items-center justify-center">
                  <AlertTriangle className="w-8 h-8 text-destructive" />
                </div>
                <h2 className="text-2xl font-bold text-white mb-3">
                  We couldn't fetch that video
                </h2>
                <p className="text-muted-foreground mb-6">{videoLinkError.message}</p>

                <div className="bg-black/30 border border-white/10 rounded-xl p-4 mb-6 text-left">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground mb-1">
                    Link you pasted
                  </p>
                  <p className="text-sm text-white/90 break-all font-mono">
                    {videoLinkError.attemptedUrl}
                  </p>
                </div>

                <div className="bg-white/5 border border-white/10 rounded-xl p-5 mb-8 text-left">
                  <p className="text-sm font-medium text-white mb-2">A few things to try:</p>
                  <ul className="text-sm text-muted-foreground space-y-1.5 list-disc list-inside">
                    <li>Make sure the post is public (not private, drafts, or for followers only).</li>
                    <li>Try a different link — e.g. the original creator's post.</li>
                    <li>Or download the video and upload the file directly (works for clips up to 100MB).</li>
                  </ul>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 justify-center">
                  <Button
                    size="lg"
                    onClick={handleStart}
                    className="h-12 px-6 rounded-xl bg-gradient-to-r from-primary to-accent hover:from-primary/90 hover:to-accent/90 text-white border-0"
                  >
                    <RefreshCw className="mr-2 w-4 h-4" /> Try again
                  </Button>
                  <Button
                    size="lg"
                    variant="secondary"
                    onClick={handleEditLink}
                    className="h-12 px-6 rounded-xl"
                  >
                    <Pencil className="mr-2 w-4 h-4" /> Edit link
                  </Button>
                  <Button
                    size="lg"
                    variant="ghost"
                    onClick={handleSwitchToFile}
                    className="h-12 px-6 rounded-xl text-white hover:bg-white/10"
                  >
                    <FileUp className="mr-2 w-4 h-4" /> Upload file instead
                  </Button>
                </div>
              </div>
            </motion.div>
          )}

          {(step === "uploading" || step === "simulating" || step === "transientRetry") && (
            <motion.div
              key="single-processing"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="p-12 sm:p-20 text-center"
            >
              <div className="relative w-32 h-32 mx-auto mb-8">
                <div className="absolute inset-0 border-4 border-white/10 rounded-full"></div>
                <div className="absolute inset-0 border-4 border-primary rounded-full border-t-transparent animate-spin"></div>
                <Brain className="w-10 h-10 text-white absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />
              </div>

              <h2 className="text-2xl font-bold text-white mb-2">
                {step === "uploading"
                  ? "Uploading content…"
                  : step === "transientRetry"
                  ? "Warming up the GPUs…"
                  : "Running neural review…"}
              </h2>

              <div className="max-w-md mx-auto mt-8 space-y-4">
                <div className="flex justify-between text-sm font-medium">
                  <span className="text-primary">
                    {step === "uploading" ? "Uploading" : (sseStatus.currentStep ?? "Initializing…")}
                  </span>
                  <span className="text-muted-foreground">
                    {step === "uploading" ? "0%" : `${sseStatus.progress ?? 0}%`}
                  </span>
                </div>
                <Progress
                  value={step === "uploading" ? 10 : (sseStatus.progress ?? 0)}
                  className="h-2 bg-white/10 [&>div]:bg-gradient-to-r [&>div]:from-primary [&>div]:to-accent"
                />
                {gpuStatus && (
                  <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground pt-2">
                    {gpuStatus.mode === "gpu" ? (
                      <><Cpu className="w-3 h-3 text-green-400" /><span className="text-green-400">GPU Inference — Modal Labs</span></>
                    ) : (
                      <><Zap className="w-3 h-3 text-yellow-400" /><span className="text-yellow-400">Demo Mode</span></>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {step === "fileError" && fileError && (
            <motion.div
              key="file-error"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, y: -20 }}
              className="p-8 sm:p-12"
            >
              <div className="max-w-xl mx-auto text-center">
                <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-destructive/10 border border-destructive/30 flex items-center justify-center">
                  <FileWarning className="w-8 h-8 text-destructive" />
                </div>
                <h2 className="text-2xl font-bold text-white mb-3">
                  We couldn't process that file
                </h2>
                <p className="text-muted-foreground mb-6">{fileError.message}</p>

                <div className="bg-black/30 border border-white/10 rounded-xl p-4 mb-6 text-left">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground mb-1">
                    File you uploaded
                  </p>
                  <p className="text-sm text-white/90 break-all font-mono">
                    {fileError.fileName}{" "}
                    <span className="text-muted-foreground/70">
                      ({(fileError.fileSize / 1024 / 1024).toFixed(2)} MB)
                    </span>
                  </p>
                </div>

                <div className="bg-white/5 border border-white/10 rounded-xl p-5 mb-8 text-left">
                  <p className="text-sm font-medium text-white mb-2">A few things to try:</p>
                  <ul className="text-sm text-muted-foreground space-y-1.5 list-disc list-inside">
                    <li>Trim the clip or export a smaller MP4/MOV (under 100MB).</li>
                    <li>Re-encode in a common codec (H.264 video, AAC audio).</li>
                    <li>Or paste a public link to the same content instead.</li>
                  </ul>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 justify-center">
                  <Button
                    size="lg"
                    onClick={handleStart}
                    className="h-12 px-6 rounded-xl bg-gradient-to-r from-primary to-accent hover:from-primary/90 hover:to-accent/90 text-white border-0"
                  >
                    <RefreshCw className="mr-2 w-4 h-4" /> Try again
                  </Button>
                  <Button
                    size="lg"
                    variant="secondary"
                    onClick={handlePickDifferentFile}
                    className="h-12 px-6 rounded-xl"
                  >
                    <FileUp className="mr-2 w-4 h-4" /> Choose a different file
                  </Button>
                  <Button
                    size="lg"
                    variant="ghost"
                    onClick={handleSwitchToLink}
                    className="h-12 px-6 rounded-xl text-white hover:bg-white/10"
                  >
                    <LinkIcon className="mr-2 w-4 h-4" /> Paste a link instead
                  </Button>
                </div>
              </div>
            </motion.div>
          )}

          {step === "failure" && simulationFailure && (
            <motion.div
              key="failure-card"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, y: -20 }}
              className="p-8 sm:p-12"
            >
              <FailureCard
                failureReason={simulationFailure.failureReason}
                rawMessage={simulationFailure.rawMessage}
                onRetry={handleManualRetry}
                retrying={retrying}
                secondaryActions={
                  <Button
                    size="lg"
                    variant="ghost"
                    onClick={() => {
                      setSimulationFailure(null);
                      setStep("input");
                    }}
                    className="h-12 px-6 rounded-xl text-white hover:bg-white/10"
                    data-testid="failure-back-to-input"
                  >
                    Choose a different upload
                  </Button>
                }
              />
            </motion.div>
          )}
        </AnimatePresence>
      </Card>
    </div>
  );
}
