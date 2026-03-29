import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";

const SCENE_DURATIONS = [6000, 6000, 6000, 6000, 6000];

export function ScoreReveal() {
  const [currentScene, setCurrentScene] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setCurrentScene((prev) => (prev + 1) % SCENE_DURATIONS.length);
    }, SCENE_DURATIONS[currentScene]);
    return () => clearTimeout(timer);
  }, [currentScene]);

  return (
    <div className="relative w-full h-full bg-[#041a15] overflow-hidden flex items-center justify-center font-sans text-white">
      {/* Background radial */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-teal-900/40 via-[#041a15] to-[#041a15]" />

      <AnimatePresence mode="wait">
        {currentScene === 0 && (
          <motion.div key="s0" className="relative z-10 text-center"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, filter: "blur(10px)" }}
            transition={{ duration: 1 }}
          >
            <div className="w-24 h-24 md:w-32 md:h-32 bg-slate-800 rounded-2xl mx-auto mb-6 flex items-center justify-center border border-slate-700 shadow-2xl">
              <motion.div className="w-12 h-12 border-4 border-teal-500 rounded-full border-t-transparent"
                animate={{ rotate: 360 }} transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
              />
            </div>
            <h1 className="text-2xl md:text-4xl font-medium text-slate-300">Analyzing Content...</h1>
          </motion.div>
        )}

        {currentScene === 1 && (
          <motion.div key="s1" className="relative z-10 w-full max-w-3xl px-8"
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -30 }}
            transition={{ duration: 0.8 }}
          >
            <div className="bg-slate-900/80 backdrop-blur border border-teal-500/30 p-8 rounded-3xl shadow-[0_0_40px_rgba(20,184,166,0.1)]">
              <h2 className="text-center text-teal-500 font-semibold mb-8 uppercase tracking-widest text-sm">Neural Virality Score</h2>
              <div className="flex justify-center items-end gap-2">
                <motion.span className="text-7xl md:text-9xl font-black text-transparent bg-clip-text bg-gradient-to-br from-white to-teal-400"
                  initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", bounce: 0.5 }}
                >
                  87
                </motion.span>
                <span className="text-2xl text-slate-500 mb-4 md:mb-6">/100</span>
              </div>
            </div>
          </motion.div>
        )}

        {currentScene === 2 && (
          <motion.div key="s2" className="relative z-10 w-full px-8"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.8 }}
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-4xl mx-auto">
              {[
                { label: 'Hook Strength', score: 92, color: 'bg-emerald-500' },
                { label: 'Retention', score: 85, color: 'bg-teal-500' },
                { label: 'Shareability', score: 88, color: 'bg-cyan-500' }
              ].map((stat, i) => (
                <motion.div key={stat.label} className="bg-slate-800/50 p-6 rounded-2xl border border-slate-700"
                  initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.2 }}
                >
                  <p className="text-slate-400 text-sm mb-4">{stat.label}</p>
                  <div className="text-3xl font-bold mb-4">{stat.score}</div>
                  <div className="h-1.5 w-full bg-slate-700 rounded-full overflow-hidden">
                    <motion.div className={`h-full ${stat.color}`} initial={{ width: 0 }} animate={{ width: `${stat.score}%` }} transition={{ delay: 0.5 + i * 0.2, duration: 1 }} />
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.div>
        )}

        {currentScene === 3 && (
          <motion.div key="s3" className="relative z-10 text-center"
            initial={{ scale: 1.2, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1 }}
          >
            <h2 className="text-4xl md:text-6xl font-bold mb-4">NeuralVirality</h2>
            <div className="flex items-center justify-center gap-2 text-teal-400">
              <span className="w-2 h-2 rounded-full bg-teal-400" />
              <span className="uppercase tracking-widest text-sm font-semibold">Predict The Unpredictable</span>
              <span className="w-2 h-2 rounded-full bg-teal-400" />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
