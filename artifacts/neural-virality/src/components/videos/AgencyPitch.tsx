import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";

const SCENE_DURATIONS = [6000, 6000, 6000, 6000, 6000];

export function AgencyPitch() {
  const [currentScene, setCurrentScene] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setCurrentScene((prev) => (prev + 1) % SCENE_DURATIONS.length);
    }, SCENE_DURATIONS[currentScene]);
    return () => clearTimeout(timer);
  }, [currentScene]);

  return (
    <div className="relative w-full h-full bg-[#020817] overflow-hidden flex items-center justify-center font-sans text-slate-100">
      {/* Background Grid */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#1e293b_1px,transparent_1px),linear-gradient(to_bottom,#1e293b_1px,transparent_1px)] bg-[size:40px_40px] opacity-20" />
      
      {/* Accent Gradient */}
      <motion.div className="absolute top-0 right-0 w-96 h-96 bg-blue-600/20 rounded-full blur-[100px]" 
        animate={{ x: currentScene === 1 ? -200 : 0, y: currentScene === 2 ? 200 : 0 }}
        transition={{ duration: 4 }}
      />

      <AnimatePresence mode="wait">
        {currentScene === 0 && (
          <motion.div key="s0" className="relative z-10 w-full px-12"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 1 }}
          >
            <div className="w-12 h-1 bg-blue-500 mb-6" />
            <h1 className="text-3xl md:text-5xl font-light text-slate-300">
              Data-Driven <br/>
              <span className="font-semibold text-white">Creative Decisions.</span>
            </h1>
          </motion.div>
        )}

        {currentScene === 1 && (
          <motion.div key="s1" className="relative z-10 w-full px-12"
            initial={{ opacity: 0, x: 50 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -50 }}
            transition={{ duration: 1 }}
          >
            <div className="grid grid-cols-2 gap-8 items-center">
              <div>
                <h2 className="text-2xl md:text-4xl font-semibold mb-4">Validate Campaigns</h2>
                <p className="text-slate-400">Before spending media budget.</p>
              </div>
              <div className="flex flex-col gap-3">
                {[85, 92, 78].map((val, i) => (
                  <div key={i} className="bg-slate-800/50 p-4 rounded-lg border border-slate-700/50 flex items-center gap-4">
                    <div className="w-8 h-8 rounded bg-blue-500/20 flex items-center justify-center text-blue-400 font-bold text-sm">A{i+1}</div>
                    <div className="flex-1 h-2 bg-slate-800 rounded-full overflow-hidden">
                      <motion.div className="h-full bg-blue-500"
                        initial={{ width: 0 }} animate={{ width: `${val}%` }} transition={{ delay: i * 0.2 + 0.5, duration: 1 }}
                      />
                    </div>
                    <span className="font-mono text-sm">{val}%</span>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        )}

        {currentScene === 2 && (
          <motion.div key="s2" className="relative z-10 flex flex-col items-center text-center px-12"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.05 }}
            transition={{ duration: 1 }}
          >
            <motion.div 
              className="w-48 h-48 md:w-64 md:h-64 rounded-full border border-yellow-500/30 flex items-center justify-center relative"
              animate={{ rotate: 360 }} transition={{ duration: 20, repeat: Infinity, ease: "linear" }}
            >
              <div className="absolute inset-4 rounded-full border border-blue-500/30 border-dashed" />
              <div className="absolute inset-8 rounded-full border border-white/10" />
              <motion.div className="w-full h-full absolute" style={{ rotate: -0 }}>
                 <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-5xl font-bold text-yellow-400 drop-shadow-[0_0_10px_rgba(234,179,8,0.5)]">
                   ROI
                 </span>
              </motion.div>
            </motion.div>
            <h2 className="text-2xl mt-8 font-medium">Maximize Return on Ad Spend</h2>
          </motion.div>
        )}

        {currentScene === 3 && (
          <motion.div key="s3" className="relative z-10 text-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1 }}
          >
            <motion.div 
              className="text-6xl md:text-8xl font-light tracking-tight"
              initial={{ y: 20 }} animate={{ y: 0 }} transition={{ duration: 1 }}
            >
              Neural<span className="font-semibold text-blue-500">Virality</span>
            </motion.div>
            <p className="mt-6 text-xl text-slate-400 tracking-widest uppercase text-sm">Enterprise Intelligence</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
