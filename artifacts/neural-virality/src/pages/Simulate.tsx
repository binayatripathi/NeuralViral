import React, { useState, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import PageMeta from "@/components/PageMeta";
import JsonLd from "@/components/JsonLd";
import { useAuth } from "@workspace/replit-auth-web";
import { useDropzone } from "react-dropzone";
import { motion, AnimatePresence } from "framer-motion";
import { UploadCloud, Link as LinkIcon, ArrowRight, CheckCircle2, Zap, Brain, Cpu, Sparkles, GitCompareArrows, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { useUploadContent, useRunSimulation, useGetGpuStatus } from "@/hooks/use-api-facade";
import { useToast } from "@/hooks/use-toast";
import { UploadContentBodyContentType } from "@workspace/api-client-react";

const BASE = (import.meta.env.BASE_URL as string)?.replace(/\/$/, "") ?? "";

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

interface CompareSlot {
  url: string;
  uploadId: string | null;
  uploading: boolean;
  error: string | null;
}

const DEFAULT_SLOT: CompareSlot = { url: "", uploadId: null, uploading: false, error: null };

export default function Simulate() {
  const [, setLocation] = useLocation();
  const { isAuthenticated } = useAuth();
  const { toast } = useToast();
  
  const searchParams = new URLSearchParams(window.location.search);
  const isDemoMode = searchParams.get('demo') === 'true' || !isAuthenticated;

  const [mode, setMode] = useState<"single" | "compare">("single");
  const [inputType, setInputType] = useState<"file" | "url">("file");
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  const [userDescription, setUserDescription] = useState("");
  
  const [step, setStep] = useState<"input" | "uploading" | "simulating">("input");
  const [simulationId, setSimulationId] = useState<string | null>(null);
  const [sseStatus, setSseStatus] = useState<SseEvent>({});
  const esRef = useRef<EventSource | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [compareSlots, setCompareSlots] = useState<CompareSlot[]>([
    { ...DEFAULT_SLOT },
    { ...DEFAULT_SLOT },
  ]);
  const [compareStep, setCompareStep] = useState<"input" | "uploading" | "submitting">("input");
  const [compareProgress, setCompareProgress] = useState<string>("");

  const uploadMutation = useUploadContent();
  const runMutation = useRunSimulation();
  const { data: gpuStatus } = useGetGpuStatus({});

  const startPolling = React.useCallback((simId: string) => {
    if (pollRef.current) return;
    pollRef.current = setInterval(async () => {
      try {
        const resp = await fetch(`${BASE}/api/simulations/${simId}/status`);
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
        setStep("input");
        toast({
          title: "Simulation Failed",
          description: data.error ?? "An unknown error occurred",
          variant: "destructive",
        });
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
      const simRes = await runMutation.mutateAsync({ data: {} });
      setSimulationId(simRes.simulationId);
    } catch (err: unknown) {
      setStep("input");
      const message = err instanceof Error ? err.message : "Failed to start demo";
      toast({ title: "Error", description: message, variant: "destructive" });
    }
  };

  const handleStart = async () => {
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
      const simRes = await runMutation.mutateAsync({ data: { uploadId, userDescription: userDescription.trim() || undefined } });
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

  const updateSlot = (idx: number, patch: Partial<CompareSlot>) => {
    setCompareSlots((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const addSlot = () => {
    if (compareSlots.length < 3) setCompareSlots((prev) => [...prev, { ...DEFAULT_SLOT }]);
  };

  const removeSlot = (idx: number) => {
    if (compareSlots.length > 2) setCompareSlots((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleCompareSubmit = async () => {
    const filledSlots = compareSlots.filter((s) => s.url.trim());
    if (filledSlots.length < 2) {
      toast({ title: "Need at least 2 URLs", description: "Enter URLs for at least 2 videos to compare.", variant: "destructive" });
      return;
    }

    setCompareStep("uploading");
    setCompareProgress("Uploading videos...");

    try {
      const uploadedIds: string[] = [];

      for (let i = 0; i < compareSlots.length; i++) {
        const slot = compareSlots[i];
        if (!slot.url.trim()) continue;
        updateSlot(i, { uploading: true, error: null });
        setCompareProgress(`Uploading video ${uploadedIds.length + 1} of ${filledSlots.length}...`);
        const urlContentType = detectUrlContentType(slot.url);
        const res = await uploadMutation.mutateAsync({ data: { url: slot.url.trim(), contentType: urlContentType } });
        uploadedIds.push(res.uploadId);
        updateSlot(i, { uploading: false, uploadId: res.uploadId });
      }

      setCompareStep("submitting");
      setCompareProgress("Starting parallel simulations...");

      const labels = compareSlots.filter((s) => s.url.trim()).map((s, i) => `Video ${i + 1}`);

      const res = await fetch(`${BASE}/api/compare`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uploadIds: uploadedIds, labels }),
      });

      const data = await res.json() as { comparisonId?: string; error?: string };

      if (!res.ok) {
        throw new Error(data.error ?? "Failed to start comparison");
      }

      setLocation(`/compare/${data.comparisonId}`);

    } catch (err: unknown) {
      setCompareStep("input");
      setCompareProgress("");
      const message = err instanceof Error ? err.message : "Failed to start comparison";
      toast({ title: "Error", description: message, variant: "destructive" });
    }
  };

  return (
    <div className="flex-1 w-full max-w-4xl mx-auto px-4 py-12 sm:px-6 lg:px-8 flex flex-col justify-center min-h-[calc(100vh-4rem)]">
      <PageMeta
        title="Analyze Viral Potential"
        description="Upload an image or video — or paste a social URL — and run NeuralViral's AI simulation pipeline to predict your content's viral score before publishing."
        canonicalPath="/simulate"
        noindex
      />
      <JsonLd data={{
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: "Analyze Viral Potential — NeuralViral",
        description: "Upload images or videos and run the NeuralViral AI pipeline — TRIBE v2, MiroFish Swarm, and AutoResearch — to predict your content's virality score before publishing.",
        url: "https://neuralviral.replit.app/simulate",
      }} />
      {isDemoMode && mode === "single" && (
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

      {/* Mode Toggle */}
      <div className="flex bg-black/40 p-1 rounded-xl mb-6 w-max mx-auto border border-white/5">
        <button
          onClick={() => setMode("single")}
          className={cn("flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-medium transition-all", mode === "single" ? "bg-white/10 text-white shadow-sm" : "text-muted-foreground hover:text-white")}
        >
          <Brain className="w-4 h-4" />
          Analyze 1 Video
        </button>
        <button
          onClick={() => { if (!isAuthenticated) { toast({ title: "Login required", description: "Sign in to use comparison mode.", variant: "destructive" }); return; } setMode("compare"); }}
          className={cn("flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-medium transition-all", mode === "compare" ? "bg-white/10 text-white shadow-sm" : "text-muted-foreground hover:text-white")}
        >
          <GitCompareArrows className="w-4 h-4" />
          Compare up to 3 Videos
        </button>
      </div>

      <Card className="overflow-hidden border-white/10 bg-white/5 backdrop-blur-xl shadow-2xl relative">
        <AnimatePresence mode="wait">
          
          {mode === "single" && (
            <>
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

                  {/* Optional user description */}
                  <div className="mt-8 max-w-xl mx-auto space-y-2">
                    <label className="block text-sm font-medium text-muted-foreground">
                      Describe your content <span className="text-muted-foreground/60 font-normal">(optional)</span>
                    </label>
                    <Textarea
                      placeholder="Topic, audience, goal — e.g. 'Product launch for eco-friendly water bottles targeting fitness enthusiasts aged 25-35, goal is brand awareness'"
                      value={userDescription}
                      onChange={(e) => setUserDescription(e.target.value)}
                      rows={3}
                      className="bg-black/20 border-white/20 text-white placeholder:text-muted-foreground/50 resize-none focus-visible:ring-primary/50"
                    />
                    <p className="text-xs text-muted-foreground">Helps the AI tailor its analysis to your specific content and audience.</p>
                  </div>

                  <div className="mt-8 flex justify-center border-t border-white/5 pt-8">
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
            </>
          )}

          {mode === "compare" && (
            <motion.div
              key="compare-input"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, y: -20 }}
              className="p-8 sm:p-10"
            >
              {compareStep === "input" ? (
                <>
                  <p className="text-center text-muted-foreground mb-8">
                    Paste 2 or 3 video URLs to run parallel simulations and compare results side-by-side.
                  </p>

                  <div className="space-y-4 mb-8">
                    {compareSlots.map((slot, i) => (
                      <div key={i} className="relative">
                        <div className={`flex items-center gap-3 p-3 border rounded-xl bg-black/20 ${slot.uploadId ? "border-primary/50" : "border-white/20"}`}>
                          <div className="flex items-center justify-center w-8 h-8 rounded-full bg-white/10 shrink-0 text-sm font-bold text-white">
                            {i + 1}
                          </div>
                          <LinkIcon className="w-4 h-4 text-muted-foreground shrink-0" />
                          <Input
                            placeholder={`Video ${i + 1} URL — paste a TikTok, YouTube, Instagram link...`}
                            className="border-0 bg-transparent text-white placeholder:text-muted-foreground focus-visible:ring-0 focus-visible:ring-offset-0 p-0 h-auto"
                            value={slot.url}
                            onChange={(e) => updateSlot(i, { url: e.target.value, uploadId: null })}
                          />
                          {slot.uploading && <div className="w-4 h-4 border-2 border-primary rounded-full border-t-transparent animate-spin shrink-0" />}
                          {slot.uploadId && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                          {compareSlots.length > 2 && (
                            <button
                              onClick={() => removeSlot(i)}
                              className="text-muted-foreground hover:text-white transition-colors shrink-0"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                        {slot.error && (
                          <p className="text-xs text-red-400 mt-1 ml-3">{slot.error}</p>
                        )}
                      </div>
                    ))}

                    {compareSlots.length < 3 && (
                      <button
                        onClick={addSlot}
                        className="w-full flex items-center justify-center gap-2 p-3 border border-dashed border-white/20 rounded-xl text-muted-foreground hover:border-primary/50 hover:text-white transition-all text-sm"
                      >
                        <Plus className="w-4 h-4" />
                        Add a 3rd video (optional)
                      </button>
                    )}
                  </div>

                  <div className="flex justify-center border-t border-white/5 pt-8">
                    <Button
                      size="lg"
                      onClick={handleCompareSubmit}
                      disabled={compareSlots.filter((s) => s.url.trim()).length < 2}
                      className="h-14 px-10 text-lg font-semibold rounded-xl bg-gradient-to-r from-primary to-accent hover:from-primary/90 hover:to-accent/90 shadow-lg shadow-primary/25 border-0 text-white"
                    >
                      <GitCompareArrows className="mr-2 w-5 h-5" />
                      Compare Videos
                    </Button>
                  </div>
                </>
              ) : (
                <div className="text-center py-12">
                  <div className="relative w-32 h-32 mx-auto mb-8">
                    <div className="absolute inset-0 border-4 border-white/10 rounded-full"></div>
                    <div className="absolute inset-0 border-4 border-primary rounded-full border-t-transparent animate-spin"></div>
                    <GitCompareArrows className="w-10 h-10 text-white absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />
                  </div>
                  <h2 className="text-2xl font-bold text-white mb-2">Setting Up Comparison...</h2>
                  <p className="text-muted-foreground">{compareProgress}</p>
                </div>
              )}
            </motion.div>
          )}

        </AnimatePresence>
      </Card>
    </div>
  );
}
