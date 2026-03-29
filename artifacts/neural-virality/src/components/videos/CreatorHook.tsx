import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";

const SCENE_DURATIONS = [5000, 5000, 5000, 5000, 5000, 5000];

export function CreatorHook() {
  const [currentScene, setCurrentScene] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setCurrentScene((prev) => (prev + 1) % SCENE_DURATIONS.length);
    }, SCENE_DURATIONS[currentScene]);
    return () => clearTimeout(timer);
  }, [currentScene]);

  return (
    <div className="relative w-full h-full bg-[#0a0a0a] overflow-hidden flex items-center justify-center font-sans text-white">
      {/* Background */}
      <motion.div 
        className="absolute inset-0 opacity-30"
        animate={{
          background: currentScene % 2 === 0 
            ? "radial-gradient(circle at 80% 20%, #f43f5e 0%, transparent 50%)" 
            : "radial-gradient(circle at 20% 80%, #ea580c 0%, transparent 50%)",
        }}
        transition={{ duration: 2 }}
      />
      
      {/* Glitch Overlay */}
      <motion.div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0IiBoZWlnaHQ9IjQiPgo8cmVjdCB3aWR0aD0iNCIgaGVpZ2h0PSI0IiBmaWxsPSIjZmZmIiBmaWxsLW9wYWNpdHk9IjAuMDUiLz4KPC9zdmc+')] opacity-20 pointer-events-none" />

      <AnimatePresence mode="wait">
        {currentScene === 0 && (
          <motion.div key="s0" className="relative z-10 text-center"
            initial={{ scale: 2, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.5, opacity: 0 }}
            transition={{ type: "spring", stiffness: 200, damping: 20 }}
          >
            <h1 className="text-5xl md:text-8xl font-black italic uppercase italic tracking-tighter text-white drop-shadow-[4px_4px_0px_#f43f5e]">
              STOP
            </h1>
            <motion.p className="text-2xl md:text-4xl mt-2 font-bold text-orange-500"
              initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}
            >
              GUESSING.
            </motion.p>
          </motion.div>
        )}

        {currentScene === 1 && (
          <motion.div key="s1" className="relative z-10 w-full px-8 flex justify-center"
            initial={{ x: "100%", skewX: -20 }}
            animate={{ x: 0, skewX: 0 }}
            exit={{ x: "-100%", skewX: 20 }}
            transition={{ duration: 0.5, type: "spring" }}
          >
            <div className="bg-rose-500 p-6 md:p-12 rounded-3xl transform rotate-[-2deg] shadow-[8px_8px_0px_#ea580c]">
              <h2 className="text-3xl md:text-6xl font-black text-black leading-none">
                TEST YOUR HOOK<br/>BEFORE YOU POST
              </h2>
            </div>
          </motion.div>
        )}

        {currentScene === 2 && (
          <motion.div key="s2" className="relative z-10 flex flex-col items-center"
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -50 }}
            transition={{ duration: 0.6 }}
          >
            <div className="flex gap-4 mb-8">
              <motion.div className="w-20 h-32 md:w-32 md:h-48 bg-white/10 rounded-xl overflow-hidden relative border-2 border-white/20"
                animate={{ y: [0, -10, 0] }} transition={{ duration: 2, repeat: Infinity }}
              >
                <div className="absolute bottom-2 left-2 right-2 h-2 bg-rose-500 rounded-full" />
              </motion.div>
              <motion.div className="w-24 h-36 md:w-40 md:h-56 bg-white/10 rounded-xl overflow-hidden relative border-4 border-rose-500 shadow-[0_0_20px_#f43f5e]"
                animate={{ scale: [1, 1.05, 1] }} transition={{ duration: 0.5, repeat: Infinity, repeatType: "reverse" }}
              >
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="text-3xl font-black text-rose-500">99%</span>
                </div>
              </motion.div>
              <motion.div className="w-20 h-32 md:w-32 md:h-48 bg-white/10 rounded-xl overflow-hidden relative border-2 border-white/20"
                animate={{ y: [0, 10, 0] }} transition={{ duration: 2, repeat: Infinity, delay: 0.5 }}
              >
                <div className="absolute bottom-2 left-2 right-2 h-2 bg-orange-500 rounded-full" />
              </motion.div>
            </div>
          </motion.div>
        )}

        {currentScene === 3 && (
          <motion.div key="s3" className="relative z-10 w-full h-full flex items-center justify-center bg-rose-600"
            initial={{ scaleY: 0 }}
            animate={{ scaleY: 1 }}
            exit={{ scaleY: 0 }}
            transition={{ duration: 0.5 }}
            style={{ originY: 0.5 }}
          >
            <h2 className="text-6xl md:text-9xl font-black text-black uppercase text-center tracking-tighter">
              Go<br/>Viral<br/>On<br/>Command
            </h2>
          </motion.div>
        )}

        {currentScene === 4 && (
          <motion.div key="s4" className="relative z-10 text-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.5 }}
          >
            <h2 className="text-4xl md:text-7xl font-black italic mb-4">NeuralVirality</h2>
            <div className="inline-block bg-orange-500 text-black px-6 py-2 rounded-full font-bold text-xl md:text-2xl transform rotate-2">
              For Creators
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
