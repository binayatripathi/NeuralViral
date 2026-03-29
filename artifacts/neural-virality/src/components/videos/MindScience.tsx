import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";

const SCENE_DURATIONS = [6000, 6000, 6000, 6000, 6000];

export function MindScience() {
  const [currentScene, setCurrentScene] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setCurrentScene((prev) => (prev + 1) % SCENE_DURATIONS.length);
    }, SCENE_DURATIONS[currentScene]);
    return () => clearTimeout(timer);
  }, [currentScene]);

  return (
    <div className="relative w-full h-full bg-[#1c1917] overflow-hidden flex items-center justify-center font-serif text-[#fafaf9]">
      {/* Background Paper Texture Simulation */}
      <div className="absolute inset-0 opacity-5 bg-[url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI4IiBoZWlnaHQ9IjgiPgo8cmVjdCB3aWR0aD0iOCIgaGVpZ2h0PSI4IiBmaWxsPSIjZmZmIiBmaWxsLW9wYWNpdHk9IjAuMSIvPgo8cGF0aCBkPSJNMCAwTDggOFpNOCAwTDAgOFoiIHN0cm9rZT0iIzAwMCIgc3Ryb2tlLW9wYWNpdHk9IjAuMSIvPgo8L3N2Zz4=')] mix-blend-overlay" />
      
      {/* Subtle Glow */}
      <motion.div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[150%] h-[150%] bg-[radial-gradient(circle_at_center,_#b45309_0%,_transparent_40%)] opacity-20 pointer-events-none" 
        animate={{ scale: [1, 1.1, 1], opacity: [0.15, 0.25, 0.15] }} transition={{ duration: 8, repeat: Infinity }}
      />

      <AnimatePresence mode="wait">
        {currentScene === 0 && (
          <motion.div key="s0" className="relative z-10 w-full px-16 text-center"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, filter: "blur(10px)" }}
            transition={{ duration: 1.5, ease: "easeOut" }}
          >
            <h1 className="text-4xl md:text-6xl font-normal leading-tight text-amber-50">
              The Science of <br/>
              <span className="italic text-amber-400">Attention.</span>
            </h1>
            <p className="mt-6 font-sans text-stone-400 tracking-widest uppercase text-xs md:text-sm">Cognitive Prediction Model</p>
          </motion.div>
        )}

        {currentScene === 1 && (
          <motion.div key="s1" className="relative z-10 w-full px-12"
            initial={{ opacity: 0, x: 50 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -50 }}
            transition={{ duration: 1.2 }}
          >
            <div className="flex flex-col md:flex-row items-center justify-between gap-12">
              <div className="flex-1 space-y-6">
                <h2 className="text-3xl font-medium text-amber-100">Dopamine Triggers</h2>
                <p className="text-stone-300 font-sans leading-relaxed text-lg">
                  Our models map content to baseline neurochemical responses, predicting engagement before the first view.
                </p>
              </div>
              <div className="flex-1 flex justify-center">
                <motion.div className="w-48 h-48 md:w-64 md:h-64 border rounded-full border-amber-900/50 relative flex items-center justify-center"
                  initial={{ rotate: -90 }} animate={{ rotate: 0 }} transition={{ duration: 2, ease: "easeOut" }}
                >
                  <motion.svg viewBox="0 0 100 100" className="w-full h-full absolute inset-0 -rotate-90">
                    <motion.circle cx="50" cy="50" r="48" fill="none" stroke="#d97706" strokeWidth="2" strokeDasharray="301"
                      initial={{ strokeDashoffset: 301 }} animate={{ strokeDashoffset: 60 }} transition={{ delay: 1, duration: 2 }}
                    />
                  </motion.svg>
                  <span className="font-sans text-3xl text-amber-500 font-light">82%</span>
                </motion.div>
              </div>
            </div>
          </motion.div>
        )}

        {currentScene === 2 && (
          <motion.div key="s2" className="relative z-10 w-full px-12"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.05 }}
            transition={{ duration: 1 }}
          >
            <div className="grid grid-cols-3 gap-8">
              {[
                { title: "Amygdala", desc: "Emotional Resonance" },
                { title: "Prefrontal", desc: "Pattern Recognition" },
                { title: "Striatum", desc: "Reward Prediction" }
              ].map((region, i) => (
                <motion.div key={region.title} className="text-center space-y-4"
                  initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.3 }}
                >
                  <div className="w-16 h-16 mx-auto rounded-full bg-amber-900/30 border border-amber-700/50 flex items-center justify-center">
                    <div className="w-2 h-2 rounded-full bg-amber-400 shadow-[0_0_10px_#f59e0b]" />
                  </div>
                  <h3 className="font-medium text-xl">{region.title}</h3>
                  <p className="font-sans text-sm text-stone-500">{region.desc}</p>
                </motion.div>
              ))}
            </div>
          </motion.div>
        )}

        {currentScene === 3 && (
          <motion.div key="s3" className="relative z-10 text-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.5 }}
          >
            <div className="inline-block border-b border-amber-800 pb-8 mb-8">
              <h2 className="text-5xl md:text-7xl font-light">NeuralVirality</h2>
            </div>
            <p className="font-sans tracking-[0.3em] uppercase text-stone-400 text-sm">Elevate your content</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
