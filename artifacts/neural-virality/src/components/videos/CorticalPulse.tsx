import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";

const SCENE_DURATIONS = [6000, 6000, 6000, 6000, 6000]; // 30s total

export function CorticalPulse() {
  const [currentScene, setCurrentScene] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setCurrentScene((prev) => (prev + 1) % SCENE_DURATIONS.length);
    }, SCENE_DURATIONS[currentScene]);
    return () => clearTimeout(timer);
  }, [currentScene]);

  return (
    <div className="relative w-full h-full bg-slate-950 overflow-hidden flex items-center justify-center font-sans text-white">
      {/* Background Layer - Persistent */}
      <motion.div
        className="absolute inset-0"
        animate={{
          background: currentScene % 2 === 0 
            ? "radial-gradient(circle at 50% 50%, #1e1b4b 0%, #020617 100%)" 
            : "radial-gradient(circle at 50% 50%, #312e81 0%, #020617 100%)",
        }}
        transition={{ duration: 3, ease: "easeInOut" }}
      />
      
      {/* Midground - Brain / Signals */}
      <motion.div 
        className="absolute w-64 h-64 md:w-96 md:h-96 rounded-full opacity-20 blur-3xl mix-blend-screen"
        animate={{
          scale: [1, 1.2, 0.9, 1.1, 1],
          opacity: [0.1, 0.3, 0.1, 0.4, 0.2],
        }}
        transition={{ duration: 6, repeat: Infinity }}
        style={{ background: "#4f46e5" }}
      />
      
      <AnimatePresence mode="wait">
        {currentScene === 0 && (
          <motion.div key="s0" className="relative z-10 flex flex-col items-center text-center"
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.2 }}
            transition={{ duration: 1.5, ease: [0.16, 1, 0.3, 1] }}
          >
            <motion.h1 
              className="text-2xl md:text-5xl font-bold tracking-tight mb-2"
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.5, duration: 1 }}
            >
              Neural<span className="text-indigo-400">Virality</span>
            </motion.h1>
            <motion.p 
              className="text-sm md:text-xl text-indigo-200/80"
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 1, duration: 1 }}
            >
              Simulating human response.
            </motion.p>
          </motion.div>
        )}
        
        {currentScene === 1 && (
          <motion.div key="s1" className="relative z-10 w-full px-8"
            initial={{ opacity: 0, x: 100 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -100 }}
            transition={{ duration: 1.2, ease: "circOut" }}
          >
            <div className="flex flex-col md:flex-row items-center justify-around h-full gap-8">
              <div className="flex-1 space-y-4">
                <motion.div className="h-2 w-full bg-indigo-900/50 rounded overflow-hidden"
                  initial={{ width: 0 }} animate={{ width: "100%" }} transition={{ delay: 0.5, duration: 2 }}
                >
                  <motion.div className="h-full bg-indigo-500" initial={{ x: "-100%" }} animate={{ x: "0%" }} transition={{ delay: 0.8, duration: 3, ease: "linear" }} />
                </motion.div>
                <h2 className="text-xl md:text-3xl font-semibold">Scanning Content</h2>
              </div>
            </div>
          </motion.div>
        )}

        {currentScene === 2 && (
          <motion.div key="s2" className="relative z-10 text-center"
            initial={{ opacity: 0, rotateX: 90 }}
            animate={{ opacity: 1, rotateX: 0 }}
            exit={{ opacity: 0, rotateX: -90 }}
            transition={{ duration: 1, ease: "backOut" }}
          >
            <motion.h2 
              className="text-4xl md:text-7xl font-black text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 to-white"
              animate={{ textShadow: ["0px 0px 0px rgba(99,102,241,0)", "0px 0px 20px rgba(99,102,241,0.8)", "0px 0px 0px rgba(99,102,241,0)"] }}
              transition={{ duration: 2, repeat: Infinity }}
            >
              87%
            </motion.h2>
            <p className="mt-2 text-indigo-200">Virality Probability</p>
          </motion.div>
        )}

        {currentScene === 3 && (
          <motion.div key="s3" className="relative z-10 w-full px-8 text-center"
            initial={{ opacity: 0, scale: 1.5 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            transition={{ duration: 1.5 }}
          >
            <h2 className="text-2xl md:text-4xl font-bold mb-4">Deep Cortical Activation</h2>
            <div className="flex justify-center gap-4">
              {[1, 2, 3].map((i) => (
                <motion.div key={i} className="w-16 h-16 md:w-24 md:h-24 rounded-full border-2 border-indigo-500/30 flex items-center justify-center"
                  initial={{ y: 50, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: i * 0.2, duration: 0.8 }}
                >
                  <motion.div className="w-8 h-8 md:w-12 md:h-12 bg-indigo-500 rounded-full blur-sm"
                    animate={{ scale: [1, 1.5, 1] }}
                    transition={{ duration: 1.5, delay: i * 0.2, repeat: Infinity }}
                  />
                </motion.div>
              ))}
            </div>
          </motion.div>
        )}

        {currentScene === 4 && (
          <motion.div key="s4" className="relative z-10 text-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 2 }}
          >
            <h2 className="text-3xl md:text-6xl font-bold tracking-tighter">
              Know Before You Post.
            </h2>
            <p className="mt-4 text-indigo-300">NeuralVirality</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
