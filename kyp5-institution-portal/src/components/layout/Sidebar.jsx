import React, { useLayoutEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import { cn, getImageUrl } from "../../lib/utils";
import {
  LayoutDashboard,
  Users,
  GraduationCap,
  CreditCard,
  UsersRound,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Building2,
  FileQuestion,
  Headphones,
  FileText,
} from "lucide-react";
import { Button } from "../ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "../ui/avatar";
import { useTenantAuth } from "../../contexts/TenantAuthContext";
import { useTenantDashboardQuery } from "../../hooks/useTenantData";
import { useSystemSettings } from "../../contexts/SettingsContext";
import { useTheme } from "next-themes";
import { motion } from "framer-motion";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../ui/tooltip";

let savedSidebarScrollTop = 0;

export function Sidebar({ collapsed, setCollapsed }) {
  const { user, institution, logout } = useTenantAuth();
  const { data: dashboardData } = useTenantDashboardQuery();
  const { settings, isLoading } = useSystemSettings();
  const { theme } = useTheme();
  const location = useLocation();
  const pathname = location.pathname;
  const navScrollRef = useRef(null);

  useLayoutEffect(() => {
    const el = navScrollRef.current;
    if (!el) return;
    if (savedSidebarScrollTop > 0) {
      el.scrollTop = savedSidebarScrollTop;
    } else {
      const activeEl = el.querySelector('[data-sidebar-active="true"]');
      if (activeEl instanceof HTMLElement) {
        activeEl.scrollIntoView({ block: "nearest" });
      }
    }
  }, [pathname]);

  // Platform branding logo for top sidebar header ONLY
  const brandLogoUrl =
    theme === "dark" && settings.brand_logo_dark_url
      ? getImageUrl(settings.brand_logo_dark_url)
      : settings.brand_logo_url
      ? getImageUrl(settings.brand_logo_url)
      : "";

  // Institution logo to display in place of profile avatar
  const institutionLogoUrl =
    dashboardData?.institution?.logoUrl || institution?.logoUrl;
  const profileAvatarUrl = institutionLogoUrl
    ? getImageUrl(institutionLogoUrl)
    : user?.avatarUrl
    ? getImageUrl(user.avatarUrl)
    : "";

  const navItems = [
    { label: "Dashboard", icon: LayoutDashboard, href: "/" },
    {
      label: "Live Support Desk",
      icon: Headphones,
      href: "/support",
      onClick: (e) => {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("open-institution-support"));
      },
    },
  ];

  const userRole = typeof user?.role === "string" ? user.role : user?.role?.name || "";
  const isAdminRole = ["INSTITUTION_OWNER", "INSTITUTION_ADMIN", "SUPER_ADMIN"].includes(userRole);

  const assessmentItems = [
    { label: "Student Directory", icon: Users, href: "/students" },
    { label: "Custom Tests", icon: FileQuestion, href: "/tests" },
    ...(isAdminRole
      ? [{ label: "Report Templates", icon: FileText, href: "/report-templates" }]
      : []),
    { label: "Student Counseling", icon: GraduationCap, href: "/counseling" },
  ];

  const adminItems = isAdminRole
    ? [
        { label: "Staff & Counselors", icon: UsersRound, href: "/staff" },
        { label: "Subscription & Seats", icon: CreditCard, href: "/billing" },
      ]
    : [];

  const bottomItems = isAdminRole
    ? [{ label: "Institution Profile", icon: Building2, href: "/profile" }]
    : [];

  const renderNavItem = (item) => {
    const isActive =
      item.href === "/"
        ? pathname === "/"
        : pathname.startsWith(item.href);

    const content = (
      <div
        data-sidebar-active={isActive ? "true" : undefined}
        className={cn(
          "flex items-center gap-3 px-3 py-2.5 rounded-xl cursor-pointer transition-all duration-200 group relative mx-1",
          isActive
            ? "bg-blue-600 text-white font-semibold shadow-sm"
            : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white font-medium"
        )}
      >
        <item.icon
          className={cn(
            "h-5 w-5 min-w-5 transition-colors",
            isActive
              ? "text-white"
              : "text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white"
          )}
        />
        {!collapsed && (
          <span
            className={cn(
              "truncate text-sm tracking-wide",
              isActive
                ? "text-white"
                : "text-slate-700 dark:text-slate-200 group-hover:text-slate-900 dark:group-hover:text-white"
            )}
          >
            {item.label}
          </span>
        )}
      </div>
    );

    if (collapsed) {
      return (
        <Tooltip key={item.href}>
          <TooltipTrigger asChild>
            <Link to={item.href} onClick={item.onClick}>
              {content}
            </Link>
          </TooltipTrigger>
          <TooltipContent
            side="right"
            sideOffset={14}
            className="ml-1 border-slate-200 bg-slate-900 text-xs font-bold text-white"
          >
            {item.label}
          </TooltipContent>
        </Tooltip>
      );
    }

    return (
      <Link key={item.href} to={item.href} onClick={item.onClick}>
        {content}
      </Link>
    );
  };

  const renderSection = (title, items) => {
    if (!items || items.length === 0) return null;
    return (
      <>
        <div className="mt-5 mb-2 px-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          {!collapsed ? (
            <p className="text-[11px] uppercase font-semibold text-slate-400 dark:text-slate-500 tracking-wider">
              {title}
            </p>
          ) : (
            <div className="border-t border-slate-200 dark:border-slate-800 mx-2" />
          )}
        </div>
        {items.map(renderNavItem)}
      </>
    );
  };

  return (
    <TooltipProvider delayDuration={0}>
      <motion.aside
        initial={false}
        animate={{ width: collapsed ? 80 : 280 }}
        className="h-screen bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-r border-slate-200 dark:border-slate-800 flex flex-col fixed left-0 top-0 z-40 transition-all duration-300 shadow-sm"
      >
        {/* Header - BRANDING LOGO ONLY */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          {!collapsed && (
            <div className="flex items-center gap-2 overflow-hidden">
              {brandLogoUrl ? (
                <div className="h-10 max-w-[160px] flex-shrink-0 flex items-center justify-start">
                  <img
                    src={brandLogoUrl}
                    alt={settings.org_name || "KYP-5 Logo"}
                    className="h-full w-auto object-contain"
                  />
                </div>
              ) : isLoading ? (
                <div className="h-10 w-28 rounded-md bg-slate-200 dark:bg-slate-800 animate-pulse" />
              ) : (
                <>
                  <div className="rounded-lg bg-blue-50 dark:bg-blue-950/60 p-1.5 flex-shrink-0">
                    <GraduationCap className="h-6 w-6 text-blue-600" />
                  </div>
                  <div className="flex min-w-0 flex-col">
                    <h1 className="truncate text-sm font-extrabold leading-tight text-slate-900 dark:text-white">
                      {settings.org_name || "KYP-5"}
                    </h1>
                    <p className="truncate text-[10px] font-semibold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                      {settings.org_short_name || "Institution Portal"}
                    </p>
                  </div>
                </>
              )}
            </div>
          )}
          {collapsed && (
            <div className="w-full flex justify-center">
              {brandLogoUrl ? (
                <div className="h-8 max-w-[50px] flex items-center justify-center">
                  <img
                    src={brandLogoUrl}
                    alt="Logo"
                    className="h-full w-auto object-contain"
                  />
                </div>
              ) : isLoading ? (
                <div className="h-8 w-8 rounded-md bg-slate-200 dark:bg-slate-800 animate-pulse" />
              ) : (
                <GraduationCap className="h-8 w-8 text-blue-600" />
              )}
            </div>
          )}
          <Button
            variant="ghost"
            size="icon"
            className={cn(
              "text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white",
              collapsed && "hidden"
            )}
            onClick={() => setCollapsed(true)}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
        </div>

        {/* Navigation */}
        <div
          ref={navScrollRef}
          onScroll={(e) => {
            savedSidebarScrollTop = e.currentTarget.scrollTop;
          }}
          className="flex-1 overflow-y-auto sidebar-scroll py-4 px-2 space-y-1"
        >
          <div className="mt-1 mb-2 px-3">
            {!collapsed ? (
              <p className="text-[11px] uppercase font-semibold tracking-wider text-slate-400 dark:text-slate-500">
                Main Menu
              </p>
            ) : (
              <div className="mx-2 border-t border-slate-200 dark:border-slate-800" />
            )}
          </div>
          {navItems.map(renderNavItem)}
          {renderSection("Academic Management", assessmentItems)}
          {renderSection("Administration", adminItems)}
          <div className="my-3 mx-2 border-t border-slate-100 dark:border-slate-800" />
          {bottomItems.map(renderNavItem)}
        </div>

        {/* Expand Button (when collapsed) */}
        {collapsed && (
          <div className="p-2 flex justify-center border-t border-slate-200 dark:border-slate-800">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setCollapsed(false)}
              className="text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        )}

        {/* User Profile Card - INSTITUTION LOGO IN PLACE OF PROFILE IMAGE */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div
            className={cn(
              "flex items-center gap-3",
              collapsed ? "justify-center" : ""
            )}
          >
            <Avatar className="h-9 w-9 border border-slate-200 dark:border-slate-700 shadow-sm bg-slate-100 shrink-0">
              <AvatarImage
                src={profileAvatarUrl}
                alt="Profile"
                className="object-contain p-0.5"
              />
              <AvatarFallback className="bg-blue-50 dark:bg-blue-950 font-bold text-blue-700 dark:text-blue-300 text-xs">
                {(institution?.name || user?.name || "Admin").substring(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            {!collapsed && (
              <div className="flex-1 min-w-0">
                <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                  {user?.name || institution?.name || "School Administrator"}
                </p>
                <p className="truncate text-xs font-medium text-slate-500 dark:text-slate-400 uppercase">
                  {user?.role?.name ? user.role.name.replace("_", " ") : "SCHOOL ADMIN"}
                </p>
              </div>
            )}
            {!collapsed && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-500/20 dark:hover:text-rose-300 shrink-0"
                onClick={() => logout()}
              >
                <LogOut className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </motion.aside>
    </TooltipProvider>
  );
}
