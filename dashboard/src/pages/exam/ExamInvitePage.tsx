import React, { useEffect } from "react";
import { useParams } from "react-router-dom";
import { ArrowRight, Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

const WEBSITE_URL =
  import.meta.env.VITE_PUBLIC_WEBSITE_URL ||
  import.meta.env.VITE_WEBSITE_URL ||
  "http://localhost:5173";

export default function ExamInvitePage() {
  const { accessCode } = useParams<{ accessCode: string }>();
  const targetUrl = `${WEBSITE_URL.replace(/\/+$/, "")}/exam/invite/${accessCode || ""}`;

  useEffect(() => {
    // Automatically redirect students to the official website candidate portal
    if (accessCode) {
      window.location.replace(targetUrl);
    }
  }, [accessCode, targetUrl]);

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <Card className="max-w-md w-full shadow-lg border text-center p-6 space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
          <Building2 className="h-6 w-6" />
        </div>
        <CardHeader className="p-0">
          <CardTitle className="text-xl font-bold">Redirecting to Assessment Portal</CardTitle>
          <CardDescription className="text-xs text-muted-foreground mt-1">
            Student assessments are conducted on the official student website.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 pt-2 space-y-3">
          <div className="p-3 bg-muted/40 rounded-xl text-xs font-mono text-muted-foreground truncate">
            {targetUrl}
          </div>
          <Button
            className="w-full gap-2"
            onClick={() => window.location.replace(targetUrl)}
          >
            <span>Proceed to Website</span>
            <ArrowRight className="h-4 w-4" />
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
