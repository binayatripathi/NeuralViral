import React, { useState, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@workspace/replit-auth-web";
import { useDropzone } from "react-dropzone";
import { motion, AnimatePresence } from "framer-motion";
import { UploadCloud, Link as LinkIcon, ArrowRight, CheckCircle2, Zap, Brain, Cpu, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { useUploadContent, useRunSimulation, useGetGpuStatus } from "@/hooks/use-api-facade";
import { useToast } from "@/hooks/use-toast";
import { UploadContentBodyContentType } from "@workspace/api-client-react";

function detectUrlContentType(url: string): UploadContentBodyContentType {
  const lower = url.toLowerCase();
  if (/tiktok\.com|youtube\.com|youtu\.be|vimeo\.com|instagram\.com\/reel|twitter\.com\/.*\/video/.test(lower)) {
    return UploadContentBodyContentType.video;
  }
  if (/\.(mp4|mov|avi|webm|mkv)(\?|$)/.test(lower)) return UploadContentBodyContentType.video;
  if (/\.(mp3|wav|ogg|flac|aac)(\?|$)/.test(lower)) return UploadContentBodyContentType.audio;
  if (/\.(jpg|jpeg|png|gif|webp|svg|bmp)(\?|$)/.test(lower)) return UploadContentBodyContentType.image;
  if (/\.(txt|md|pdf|docx?)(\?|$)/.test(lower)) return UploadContentBodyContentType.text;
  return UploadContentBodyContentType.image;
}

interface SseEvent {
  status?: string;
  progress?: number;
  currentStep?: string | null;
  result?: unknown;
  error?: string;
}

export default function Simulate() {
  const [, setLocation] = useLocation();
  const { isAuthenticated } = useAuth();
  const { toast } = useToast();
  
  const searchParams = new URLSearchParams(window.location.search);
  const isDemoMode = searchParams.get('demo') === 'true' || !isAuthenticated;

  const [inputType, setInputType] = useState<"file" | "url">("file");
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  
  const [step, setStep] = useState<"input" | "uploading" | "simulating">("input");
  const [simulationId, setSimulationId] = useState<string | null>(null);
  const [sseStatus, setSseStatus] = useState<SseEvent>({});
  const esRef = useRef<EventSource | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const uploadMutation = useUploadContent();
  const runMutation = useRunSimulation();
  const { data: gpuStatus } = useGetGpuStatus({});

  // Poll /simulations/:id/status until terminal state (used as SSE fallback)
  const startPolling = React.useCallback((simId: string) => {
    if (pollRef.current) return; // already polling
    const baseUrl = (import.meta.env.BASE_URL as string).replace(/\/$/, "");
    pollRef.current = setInterval(async () => {
      try {
        const resp = await fetch(`${baseUrl}/api/simulations/${simId}/status`);
        if (!resp.ok) return;
        const data: SseEvent = await resp.json() as SseEvent;
        setSseStatus(data);
        if (data.status === "completed") {
          clearInterval(pollRef.current!);
          pollRef.current = null;
          setTimeout(() => setLocation(`/results/${simId}`), 800);
        } else if (data.status === "failed") {
          clearInterval(pollRef.current!);
          pollRef.current = null;
          setStep("input");
          toast({
            title: "Simulation Failed",
            description: data.error ?? "An unknown error occurred",
            variant: "destructive",
          });
        }
      } catch {
        // network error — keep polling
      }
    }, 3000);
  }, [setLocation, toast]);

  useEffect(() => {
    if (!simulationId || step !== "simulating") return;
    const baseUrl = (import.meta.env.BASE_URL as string).replace(/\/$/, "");
    const es = new EventSource(`${baseUrl}/api/simulations/${simulationId}/stream`);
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
        setStep("input");
        toast({
          title: "Simulation Failed",
          description: data.error ?? "An unknown error occurred",
          variant: "destructive",
        });
      }
    };

    es.onerror = () => {
      // SSE closed (timeout, network, cold-start) — fall back to polling so
      // GPU workloads that exceed the 60s SSE window still complete for the user.
      es.close();
      startPolling(simulationId);
    };

    return () => {
      es.close();
      esRef.current = null;
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    };
  }, [simulationId, step, setLocation, toast, startPolling]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: (acceptedFiles) => setFile(acceptedFiles[0]),
    accept: {
      'image/*': ['.jpeg', '.jpg', '.png', '.webp'],
      'video/*': ['.mp4', '.mov', '.webm']
    },
    maxFiles: 1
  });

  const handleRunDemo = async () => {
    setStep("simulating");
    try {
      // Demo simulations: no upload, server creates placeholder and runs AI-integrations pipeline
      const simRes = await runMutation.mutateAsync({ data: {} });
      setSimulationId(simRes.simulationId);
    } catch (err: unknown) {
      setStep("input");
      const message = err instanceof Error ? err.message : "Failed to start demo";
      toast({ title: "Error", description: message, variant: "destructive" });
    }
  };

  const handleStart = async () => {
    // Demo mode with no file/URL: launch demo without upload
    if (isDemoMode && !file && !url) {
      await handleRunDemo();
      return;
    }

    if (inputType === "file" && !file) return;
    if (inputType === "url" && !url) return;

    setStep("uploading");
    
    try {
      let uploadId = "";
      
      if (inputType === "file" && file) {
        const ctype = file.type.startsWith("video") ? "video" : "image";
        const res = await uploadMutation.mutateAsync({ data: { file, contentType: ctype }});
        uploadId = res.uploadId;
      } else {
        const urlContentType = detectUrlContentType(url);
        const res = await uploadMutation.mutateAsync({ data: { url, contentType: urlContentType }});
        uploadId = res.uploadId;
      }

      setStep("simulating");
      // Server determines isDemo server-side based on whether uploadId is present
      const simRes = await runMutation.mutateAsync({ data: { uploadId } });
      setSimulationId(simRes.simulationId);

    } catch (err: unknown) {
      setStep("input");
      const message = err instanceof Error ? err.message : "Failed to start simulation";
      const code = (err as Record<string, unknown>)?.code;
      if (code === "LIMIT_REACHED") {
        toast({
          title: "Limit Reached",
          description: "You've used all free simulations this month.",
          variant: "destructive"
        });
      } else {
        toast({
          title: "Error",
          description: message,
          variant: "destructive"
        });
      }
    }
  };

  return (
    <div className="flex-1 w-full max-w-4xl mx-auto px-4 py-12 sm:px-6 lg:px-8 flex flex-col justify-center min-h-[calc(100vh-4rem)]">
      
      {isDemoMode && (
        <div className="mb-8 p-4 bg-accent/10 border border-accent/20 rounded-xl flex items-start gap-3">
          <Zap className="w-5 h-5 text-accent shrink-0 mt-0.5" />
          <div className="flex-1">
            <h3 className="text-white font-medium">Demo Mode Active</h3>
            <p className="text-sm text-accent-foreground/80">
              Try the analysis engine instantly on a pre-loaded sample ad — no upload required. Log in to analyze your own content with real GPU inference.
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="shrink-0 border-accent/40 text-accent hover:bg-accent/10"
            onClick={handleRunDemo}
            disabled={step === "simulating" || runMutation.isPending}
          >
            Run Demo Analysis
          </Button>
        </div>
      )}

      <div className="text-center mb-10">
        <h1 className="text-4xl font-display font-bold text-white mb-3">Analyze Viral Potential</h1>
        <p className="text-muted-foreground text-lg max-w-2xl mx-auto">
          Provide your content and let the neural swarm pipeline predict its performance.
        </p>
      </div>

      <Card className="overflow-hidden border-white/10 bg-white/5 backdrop-blur-xl shadow-2xl relative">
        <AnimatePresence mode="wait">
          
          {step === "input" && (
            <motion.div 
              key="input"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, y: -20 }}
              className="p-8 sm:p-12"
            >
              <div className="flex bg-black/40 p-1 rounded-xl mb-8 w-max mx-auto border border-white/5">
                <button 
                  onClick={() => setInputType("file")}
                  className={cn("px-6 py-2 rounded-lg text-sm font-medium transition-all", inputType === "file" ? "bg-white/10 text-white shadow-sm" : "text-muted-foreground hover:text-white")}
                >
                  Upload File
                </button>
                <button 
                  onClick={() => setInputType("url")}
                  className={cn("px-6 py-2 rounded-lg text-sm font-medium transition-all", inputType === "url" ? "bg-white/10 text-white shadow-sm" : "text-muted-foreground hover:text-white")}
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
                    file ? "border-solid border-primary/50 bg-primary/5" : ""
                  )}
                >
                  <input {...getInputProps()} />
                  {file ? (
                    <div className="flex flex-col items-center">
                      <CheckCircle2 className="w-12 h-12 text-primary mb-4" />
                      <p className="text-lg font-medium text-white">{file.name}</p>
                      <p className="text-sm text-muted-foreground mt-1">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
                      <Button variant="ghost" size="sm" className="mt-4" onClick={(e) => { e.stopPropagation(); setFile(null); }}>
                        Remove File
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center">
                      <div className="w-16 h-16 bg-white/5 rounded-full flex items-center justify-center mb-6">
                        <UploadCloud className="w-8 h-8 text-muted-foreground" />
                      </div>
                      <p className="text-xl font-medium text-white mb-2">
                        {isDragActive ? "Drop content here" : "Drag & drop content here"}
                      </p>
                      <p className="text-sm text-muted-foreground mb-6">Supports MP4, MOV, JPG, PNG (Max 100MB)</p>
                      <Button variant="secondary" className="pointer-events-none">Browse Files</Button>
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
                  <p className="text-sm text-muted-foreground text-center">Paste a link to a public social media post.</p>
                </div>
              )}

              <div className="mt-10 flex justify-center border-t border-white/5 pt-8">
                <Button 
                  size="lg" 
                  onClick={handleStart}
                  disabled={inputType === 'file' ? !file : !url}
                  className="h-14 px-10 text-lg font-semibold rounded-xl bg-gradient-to-r from-primary to-accent hover:from-primary/90 hover:to-accent/90 shadow-lg shadow-primary/25 border-0 text-white"
                >
                  Run Simulation <ArrowRight className="ml-2 w-5 h-5" />
                </Button>
              </div>
            </motion.div>
          )}

          {(step === "uploading" || step === "simulating") && (
            <motion.div 
              key="processing"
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
                {step === "uploading" ? "Uploading Content..." : "Running AI Pipeline..."}
              </h2>
              
              <div className="max-w-md mx-auto mt-8 space-y-4">
                <div className="flex justify-between text-sm font-medium">
                  <span className="text-primary">
                    {step === "uploading" ? "Uploading" : (sseStatus.currentStep ?? "Initializing...")}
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
                    ) : gpuStatus.mode === "ai-integrations" ? (
                      <><Sparkles className="w-3 h-3 text-blue-400" /><span className="text-blue-400">AI Analysis — Replit AI Integrations</span></>
                    ) : (
                      <><Zap className="w-3 h-3 text-yellow-400" /><span className="text-yellow-400">Demo Mode</span></>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          )}

        </AnimatePresence>
      </Card>
    </div>
  );
}
