import React, { useState } from "react";
import { useAuth } from "@workspace/replit-auth-web";
import { CreditCard, User, LogOut, ArrowRight, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card";
import { useGetUserSubscription, useCreatePortalSession } from "@/hooks/use-api-facade";
import { format } from "date-fns";

export default function Settings() {
  const { user, logout } = useAuth();
  const { data: subData, isLoading: subLoading } = useGetUserSubscription();
  const portalMutation = useCreatePortalSession();
  const [portalLoading, setPortalLoading] = useState(false);

  const handlePortal = async () => {
    setPortalLoading(true);
    try {
      const res = await portalMutation.mutateAsync(undefined);
      if (res.url) window.location.href = res.url;
    } catch (e) {
      console.error(e);
      setPortalLoading(false);
    }
  };

  const hasPro = subData?.subscription?.status === 'active';

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 w-full space-y-6">
      <div>
        <h1 className="text-3xl font-display font-bold text-white">Settings</h1>
        <p className="text-muted-foreground mt-1">Manage your account and billing.</p>
      </div>

      <div className="grid grid-cols-1 gap-6">
        <Card className="border-white/10 bg-white/5 backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <User className="w-5 h-5 text-muted-foreground" /> Account Details
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-4">
              {user?.profileImageUrl ? (
                <img src={user.profileImageUrl} alt="Avatar" className="w-16 h-16 rounded-full border border-white/20" />
              ) : (
                <div className="w-16 h-16 rounded-full bg-white/10 flex items-center justify-center text-xl font-bold">
                  {user?.firstName?.charAt(0) || user?.email?.charAt(0) || 'U'}
                </div>
              )}
              <div>
                <p className="text-lg font-medium text-white">{user?.firstName} {user?.lastName}</p>
                <p className="text-muted-foreground">{user?.email}</p>
              </div>
            </div>
          </CardContent>
          <CardFooter className="border-t border-white/5 pt-4">
            <Button variant="destructive" onClick={logout} className="gap-2">
              <LogOut className="w-4 h-4" /> Sign Out
            </Button>
          </CardFooter>
        </Card>

        <Card className="border-white/10 bg-white/5 backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-muted-foreground" /> Subscription Plan
            </CardTitle>
            <CardDescription>Manage your billing and tier</CardDescription>
          </CardHeader>
          <CardContent>
            {subLoading ? (
              <div className="animate-pulse flex space-x-4">
                <div className="flex-1 space-y-4 py-1">
                  <div className="h-4 bg-white/10 rounded w-3/4"></div>
                  <div className="h-4 bg-white/10 rounded w-1/2"></div>
                </div>
              </div>
            ) : hasPro ? (
              <div className="flex items-center justify-between p-4 bg-primary/10 border border-primary/20 rounded-xl">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <ShieldCheck className="w-5 h-5 text-primary" />
                    <span className="font-bold text-white text-lg">Pro Tier Active</span>
                  </div>
                  <p className="text-sm text-primary/80">
                    {typeof subData.subscription?.['current_period_end'] === 'number' && (
                      <>Your subscription renews on {format(new Date(subData.subscription['current_period_end'] * 1000), 'MMM d, yyyy')}.</>
                    )}
                  </p>
                </div>
              </div>
            ) : (
              <div className="p-4 bg-white/5 border border-white/10 rounded-xl">
                <span className="font-bold text-white">Free Tier</span>
                <p className="text-sm text-muted-foreground mt-1 mb-4">
                  You are currently on the free tier with 5 simulations per month.
                </p>
              </div>
            )}
          </CardContent>
          <CardFooter className="border-t border-white/5 pt-4">
            {hasPro ? (
              <Button variant="outline" onClick={handlePortal} disabled={portalLoading} className="border-white/20 text-white">
                {portalLoading ? 'Loading Portal...' : 'Manage Billing & Invoices'} <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            ) : (
              <Button onClick={() => window.location.href = '/pricing'} className="bg-gradient-to-r from-primary to-accent">
                Upgrade to Pro <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            )}
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
