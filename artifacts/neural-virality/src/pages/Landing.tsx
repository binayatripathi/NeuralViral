import React from "react";
import { Link } from "wouter";
import { Users, Zap, ArrowRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@workspace/replit-auth-web";
import { motion } from "framer-motion";
import { NeuralViralIcon } from "@/components/NeuralViralLogo";

export default function Landing() {
  const { isAuthenticated, login } = useAuth();

  return (
    <div className="flex-1 w-full relative overflow-hidden">
      {/* Background with Grid & Image */}
      <div className="absolute inset-0 z-0">
        <div 
          className="absolute inset-0 bg-cover bg-center bg-no-repeat opacity-15 mix-blend-screen"
          style={{ backgroundImage: `url(${import.meta.env.BASE_URL}images/neural-bg.png)` }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-background/10 via-background/80 to-background" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)]" />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-32 pb-24 relative z-10">
        <div className="text-center max-w-4xl mx-auto">
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-primary mb-8"
          >
            <Sparkles className="w-4 h-4" />
            <span className="text-sm font-medium">Powered by Meta FAIR TRIBE v2</span>
          </motion.div>
          
          <motion.h1 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="text-5xl md:text-7xl font-display font-extrabold tracking-tight mb-6"
          >
            Predict viral potential <br/>
            <span className="text-gradient">before you publish.</span>
          </motion.h1>
          
          <motion.p 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.2 }}
            className="text-lg md:text-xl text-muted-foreground mb-10 max-w-2xl mx-auto leading-relaxed"
          >
            Upload your content and let our ensemble of 3 state-of-the-art AI models encode neural patterns, simulate social swarms, and optimize for virality.
          </motion.p>
          
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.3 }}
            className="flex flex-col sm:flex-row items-center justify-center gap-4"
          >
            {isAuthenticated ? (
              <Link href="/dashboard" className="w-full sm:w-auto">
                <Button size="lg" className="w-full sm:w-auto h-14 px-8 text-lg font-semibold rounded-xl bg-white text-black hover:bg-gray-200">
                  Go to Dashboard <ArrowRight className="ml-2 w-5 h-5" />
                </Button>
              </Link>
            ) : (
              <Button size="lg" onClick={login} className="w-full sm:w-auto h-14 px-8 text-lg font-semibold rounded-xl bg-white text-black hover:bg-gray-200">
                Start Free Trial <ArrowRight className="ml-2 w-5 h-5" />
              </Button>
            )}
            
            <Link href="/simulate?demo=true" className="w-full sm:w-auto">
              <Button size="lg" variant="outline" className="w-full sm:w-auto h-14 px-8 text-lg font-semibold rounded-xl border-white/20 bg-white/5 hover:bg-white/10 text-white backdrop-blur-md">
                Run Live Demo
              </Button>
            </Link>
          </motion.div>
          
          <motion.p 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.4 }}
            className="mt-6 text-sm text-muted-foreground"
          >
            Get 5 free simulations per month. No credit card required.
          </motion.p>
        </div>

        <motion.div 
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, delay: 0.5 }}
          className="mt-32 grid grid-cols-1 md:grid-cols-3 gap-8"
        >
          <div className="bg-white/5 border border-white/10 rounded-2xl p-8 backdrop-blur-sm relative overflow-hidden group hover:border-primary/50 transition-colors">
            <div className="absolute top-0 right-0 w-32 h-32 bg-primary/10 rounded-full blur-3xl group-hover:bg-primary/20 transition-all" />
            <div className="mb-6"><NeuralViralIcon size={40} dark /></div>
            <h3 className="text-xl font-bold mb-3 text-white">TRIBE v2 Encoding</h3>
            <p className="text-muted-foreground">Meta FAIR's 980M-param multimodal model simulates human brain region activation in response to your content.</p>
          </div>
          
          <div className="bg-white/5 border border-white/10 rounded-2xl p-8 backdrop-blur-sm relative overflow-hidden group hover:border-accent/50 transition-colors">
            <div className="absolute top-0 right-0 w-32 h-32 bg-accent/10 rounded-full blur-3xl group-hover:bg-accent/20 transition-all" />
            <Users className="w-10 h-10 text-accent mb-6" />
            <h3 className="text-xl font-bold mb-3 text-white">MiroFish Swarm</h3>
            <p className="text-muted-foreground">Spawns a multi-agent social simulation network to measure true organic share probability and sentiment.</p>
          </div>
          
          <div className="bg-white/5 border border-white/10 rounded-2xl p-8 backdrop-blur-sm relative overflow-hidden group hover:border-blue-500/50 transition-colors">
            <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500/10 rounded-full blur-3xl group-hover:bg-blue-500/20 transition-all" />
            <Zap className="w-10 h-10 text-blue-400 mb-6" />
            <h3 className="text-xl font-bold mb-3 text-white">AutoResearch</h3>
            <p className="text-muted-foreground">Autonomous GPU optimization loop that iterates over your content to generate actionable, virality-boosting improvements.</p>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
