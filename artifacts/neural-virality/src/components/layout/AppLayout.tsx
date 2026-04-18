import React from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@workspace/replit-auth-web";
import { Settings, LogOut, Sparkles, LayoutDashboard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";
import NeuralViralLogo from "@/components/NeuralViralLogo";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated, login, logout, isLoading } = useAuth();
  const [location] = useLocation();

  const navLinks = isAuthenticated
    ? [
        { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
        { href: "/simulate", label: "Review", icon: Sparkles },
        { href: "/settings", label: "Settings", icon: Settings },
      ]
    : [];

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col font-sans selection:bg-primary/30">
      <nav className="sticky top-0 z-50 border-b border-white/5 bg-background/60 backdrop-blur-xl supports-[backdrop-filter]:bg-background/40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16">
            <Link href={isAuthenticated ? "/dashboard" : "/"} className="flex items-center group">
              <NeuralViralLogo size={36} dark showWordmark />
            </Link>

            <div className="flex items-center gap-6">
              <div className="hidden md:flex items-center gap-1">
                {navLinks.map((link) => {
                  const isActive =
                    location === link.href || location.startsWith(`${link.href}/`);
                  return (
                    <Link
                      key={link.href}
                      href={link.href}
                      className={cn(
                        "flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-200",
                        isActive
                          ? "bg-white/10 text-white shadow-[inset_0_1px_0_0_rgba(255,255,255,0.1)]"
                          : "text-muted-foreground hover:text-white hover:bg-white/5",
                      )}
                    >
                      <link.icon className="w-4 h-4" />
                      {link.label}
                    </Link>
                  );
                })}
              </div>

              <div className="flex items-center gap-3 border-l border-white/10 pl-6 ml-2">
                {!isLoading &&
                  (isAuthenticated ? (
                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-2">
                        {user?.profileImageUrl && (
                          <img
                            src={user.profileImageUrl}
                            alt="Avatar"
                            className="w-8 h-8 rounded-full border border-white/20"
                          />
                        )}
                        <span className="text-sm font-medium hidden sm:block">
                          {user?.firstName || user?.email?.split("@")[0] || "User"}
                        </span>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={logout}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <LogOut className="w-4 h-4" />
                      </Button>
                    </div>
                  ) : (
                    <Button
                      onClick={login}
                      className="bg-white text-black hover:bg-gray-200 rounded-full font-semibold px-6 shadow-lg shadow-white/10"
                    >
                      Sign In
                    </Button>
                  ))}
              </div>
            </div>
          </div>
        </div>
      </nav>

      <main className="flex-1 w-full relative flex flex-col">
        <AnimatePresence mode="wait">
          <motion.div
            key={location}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.3 }}
            className="flex-1 flex flex-col h-full"
          >
            {children}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
