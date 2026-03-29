import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";

const SCENE_DURATIONS = [6000, 6000, 6000, 6000, 6000];

export function SwarmIntelligence() {
  const [currentScene, setCurrentScene] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setCurrentScene((prev) => (prev + 1) % SCENE_DURATIONS.length);
    }, SCENE_DURATIONS[currentScene]);
    return () => clearTimeout(timer);
  }, [currentScene]);

  // Generate particles
  const particles = Array.from({ length: 40 });

  return (
    <div className="relative w-full h-full bg-slate-900 overflow-hidden flex items-center justify-center font-sans text-white">
      {/* Background */}
      <div className="absolute inset-0 bg-gradient-to-br from-purple-950 via-slate-900 to-cyan-950" />
      
      {/* Swarm Particles */}
      <div className="absolute inset-0 overflow-hidden">
        {particles.map((_, i) => (
          <motion.div
            key={i}
            className="absolute w-1.5 h-1.5 bg-cyan-400 rounded-full"
            initial={{
              x: Math.random() * 100 + "vw",
              y: Math.random() * 100 + "vh",
              opacity: Math.random() * 0.5 + 0.1,
            }}
            animate={{
              x: currentScene === 2 ? "50vw" : Math.random() * 100 + "vw",
              y: currentScene === 2 ? "50vh" : Math.random() * 100 + "vh",
              scale: currentScene === 2 ? 0.5 : Math.random() * 2 + 1,
            }}
            transition={{
              duration: Math.random() * 3 + 2,
              ease: "easeInOut",
            }}
          />
        ))}
      </div>

      <AnimatePresence mode="wait">
        {currentScene === 0 && (
          <motion.div key="s0" className="relative z-10 text-center"
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 2, opacity: 0 }}
            transition={{ duration: 1, type: "spring" }}
          >
            <h1 className="text-3xl md:text-6xl font-black text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-violet-500">
              500+ AI Personas
            </h1>
            <motion.p className="text-lg md:text-2xl mt-4 text-cyan-100"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }}
            >
              Simulating the internet.
            </motion.p>
          </motion.div>
        )}

        {currentScene === 1 && (
          <motion.div key="s1" className="relative z-10 w-full max-w-2xl px-4"
            initial={{ x: -100, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 100, opacity: 0 }}
            transition={{ duration: 0.8, ease: "easeOut" }}
          >
            <div className="grid grid-cols-2 gap-4">
              {['Tech Bros', 'Gen Z', 'Moms', 'Gamers'].map((group, i) => (
                <motion.div key={group} className="bg-white/10 backdrop-blur border border-white/20 p-4 rounded-xl"
                  initial={{ y: 20, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: i * 0.2 }}
                >
                  <p className="font-bold text-cyan-300">{group}</p>
                  <div className="w-full h-1 bg-white/20 mt-2 rounded">
                    <motion.div className="h-full bg-violet-500 rounded"
                      initial={{ width: 0 }} animate={{ width: `${Math.random() * 60 + 30}%` }} transition={{ delay: i * 0.2 + 0.5, duration: 1 }}
                    />
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.div>
        )}

        {currentScene === 2 && (
          <motion.div key="s2" className="relative z-10 flex items-center justify-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 0.5 }}
            transition={{ duration: 1 }}
          >
            <div className="w-32 h-32 md:w-48 md:h-48 rounded-full border-4 border-cyan-400 flex items-center justify-center relative">
              <motion.div className="absolute inset-0 rounded-full border-4 border-violet-500"
                animate={{ rotate: 360 }} transition={{ duration: 3, repeat: Infinity, ease: "linear" }}
                style={{ borderTopColor: 'transparent', borderBottomColor: 'transparent' }}
              />
              <span className="text-2xl md:text-4xl font-bold">Consensus</span>
            </div>
          </motion.div>
        )}

        {currentScene === 3 && (
          <motion.div key="s3" className="relative z-10 text-center space-y-4"
            initial={{ y: 50, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -50, opacity: 0 }}
            transition={{ duration: 0.8 }}
          >
            <h2 className="text-2xl md:text-5xl font-bold">They all clicked.</h2>
            <p className="text-xl text-cyan-200">Will your audience?</p>
          </motion.div>
        )}

        {currentScene === 4 && (
          <motion.div key="s4" className="relative z-10 text-center"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1 }}
          >
            <h2 className="text-4xl md:text-6xl font-black mb-2">NeuralVirality</h2>
            <p className="text-violet-300 font-medium tracking-widest uppercase">Swarm Intelligence</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
