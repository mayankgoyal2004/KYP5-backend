import { useLayoutEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard,
  BookOpen,
  ClipboardCheck,
  Users,
  GraduationCap,
  FolderOpen,
  Images,
  FileText,
  FolderTree,
  Handshake,
  Trophy,
  UsersRound,
  UserSquare2,
  BarChart3,
  Shield,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Quote,
  MessageSquare,
  MailPlus,
  Globe,
  Trash2,
  Settings,
  HelpCircle,
  Tags,
  CalendarDays,
  MonitorUp,
  BriefcaseBusiness,
  GitBranch,
  GitMerge,
  ListOrdered,
  Lightbulb,
  Layers,
  Building2,
  CreditCard,
  Headphones,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useTheme } from "next-themes";
import { useAuth } from "@/hooks/useAuth";
import { useSystemSettings } from "@/contexts/SettingsContext";
import { getImageUrl } from "@/lib/utils";
import { motion } from "framer-motion";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface SidebarProps {
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
}

let savedSidebarScrollTop = 0;

export function Sidebar({ collapsed, setCollapsed }: SidebarProps) {
  const { user, logout, canAny } = useAuth();
  const { settings, isLoading } = useSystemSettings();
  const { theme } = useTheme();
  const location = useLocation();
  const pathname = location.pathname;
  const navScrollRef = useRef<HTMLDivElement>(null);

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

  const getLogo = () => {
    if (theme === "dark" && settings.brand_logo_dark_url) {
      return getImageUrl(settings.brand_logo_dark_url);
    }
    return settings.brand_logo_url ? getImageUrl(settings.brand_logo_url) : "";
  };

  const logoUrl = getLogo();

  const navItems = [
    { label: "Dashboard", icon: LayoutDashboard, href: "/dashboard" },
    { label: "Live Support Desk", icon: Headphones, href: "/support-desk" },

    {
      label: "Tests",
      icon: ClipboardCheck,
      href: "/tests",
      module: "tests",
    },
    {
      label: "Students",
      icon: GraduationCap,
      href: "/students",
      module: "students",
    },
    {
      label: "Results",
      icon: BarChart3,
      href: "/results",
      module: "tests",
    },
  ];

  const cmsItems = [
    {
      label: "Blogs",
      icon: FileText,
      href: "/blogs",
      module: "blogs",
    },
    {
      label: "Blogs Category",
      icon: FolderTree,
      href: "/blog-categories",
      module: "blog_categories",
    },
    {
      label: "Testimonials",
      icon: Quote,
      href: "/testimonials",
      module: "testimonials",
    },
    {
      label: "Services",
      icon: BriefcaseBusiness,
      href: "/services",
      module: "services",
    },
    // {
    //   label: "Help Center",
    //   icon: HelpCircle,
    //   href: "/help-center",
    //   module: "help_center",
    // },
    {
      label: "Subscription Plans",
      icon: Tags,
      href: "/pricing-plans",
      module: "pricing",
    },
    {
      label: "Gallery",
      icon: Images,
      href: "/gallery",
      module: "gallery",
    },
    {
      label: "Team",
      icon: UserSquare2,
      href: "/team",
      module: "teams",
    },
    {
      label: "Contact Messages",
      icon: MessageSquare,
      href: "/contacts",
      module: "contacts",
    },
    {
      label: "Newsletter",
      icon: MailPlus,
      href: "/newsletter",
      module: "newsletter",
    },
    {
      label: "Privacy Policy",
      icon: Shield,
      href: "/privacy-policy",
    },
    {
      label: "Terms & Conditions",
      icon: FileText,
      href: "/terms-conditions",
    },
    // {
    //   label: "Languages",
    //   icon: Globe,
    //   href: "/languages",
    //   module: "languages",
    // },
  ];

  const adminItems = [
    { label: "User Management", icon: Users, href: "/users", module: "users" },
    {
      label: "Roles & Permissions",
      icon: Shield,
      href: "/permissions",
      module: "users",
    },
    // {
    //   label: "Recycle Bin",
    //   icon: Trash2,
    //   href: "/recycle-bin",
    //   module: "recycle_bin",
    // },
  ];

  const assessmentItems = [
    {
      label: "Assessment Groups",
      icon: GitBranch,
      href: "/assessment-groups",
      module: "assessment-groups",
    },
    {
      label: "Assessment Sub-Groups",
      icon: GitMerge,
      href: "/assessment-sub-groups",
      module: "assessment-sub-groups",
    },
    {
      label: "Option Scores",
      icon: ListOrdered,
      href: "/assessment-option-scores",
      module: "assessment-option-scores",
    },

    {
      label: "Report Templates",
      icon: FileText,
      href: "/report-templates",
      module: "report-templates",
    },
    {
      label: "Institutions",
      icon: Building2,
      href: "/institutions",
      module: "institutions",
    },
    {
      label: "Institution Subscriptions",
      icon: CreditCard,
      href: "/institution-subscriptions",
      module: "institutions",
    },
    {
      label: "Student Counseling",
      icon: MessageSquare,
      href: "/counseling",
      module: "institutions",
    },
  ];

  const filterItems = (items: typeof navItems) =>
    items.filter(
      (item) =>
        !item.module ||
        canAny(item.module) ||
        user?.role?.name === "SUPER_ADMIN",
    );

  const bottomItems = [
    {
      label: "Settings",
      icon: Settings,
      href: "/settings",
      module: "settings",
    },
    // {
    //   label: "Audit Logs",
    //   icon: Shield,
    //   href: "/audit-logs",
    //   module: "audit_logs",
    // },
    {
      label: "Recycle Bin",
      icon: Trash2,
      href: "/recycle-bin",
      module: "recycle_bin",
    },
  ].filter(
    (item) =>
      !item.module || canAny(item.module) || user?.role?.name === "SUPER_ADMIN",
  );

  const filteredNavItems = filterItems(navItems);
  const filteredCmsItems = filterItems(cmsItems);
  const filteredAssessmentItems = filterItems(assessmentItems);
  const filteredAdminItems = filterItems(adminItems);
  const filteredSettingsItems = filterItems(bottomItems);

  const renderNavItem = (item: (typeof navItems)[0]) => {
    const isActive =
      pathname === item.href || pathname.startsWith(item.href + "/");
    const content = (
      <div
        data-sidebar-active={isActive ? "true" : undefined}
        className={cn(
          "flex items-center gap-3 px-3 py-2.5 rounded-xl cursor-pointer transition-all duration-200 group relative mx-1",
          isActive
            ? "bg-blue-600 text-white font-semibold shadow-sm"
            : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white font-medium",
        )}
      >
        <item.icon
          className={cn(
            "h-5 w-5 min-w-5 transition-colors",
            isActive
              ? "text-white"
              : "text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white",
          )}
        />
        {!collapsed && (
          <span
            className={cn(
              "truncate text-sm tracking-wide",
              isActive
                ? "text-white"
                : "text-slate-700 dark:text-slate-200 group-hover:text-slate-900 dark:group-hover:text-white",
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
            <Link to={item.href}>{content}</Link>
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
      <Link key={item.href} to={item.href}>
        {content}
      </Link>
    );
  };

  const renderSection = (title: string, items: typeof navItems) => {
    if (items.length === 0) return null;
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
        {/* Header */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          {!collapsed && (
            <div className="flex items-center gap-2 overflow-hidden">
              {logoUrl ? (
                <div className="h-10 max-w-[160px] flex-shrink-0 flex items-center justify-start">
                  <img
                    src={logoUrl}
                    alt="Logo"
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
                      {settings.org_name || "Dashboard"}
                    </h1>
                    <p className="truncate text-[10px] font-semibold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                      {settings.org_short_name || "Admin Portal"}
                    </p>
                  </div>
                </>
              )}
            </div>
          )}
          {collapsed && (
            <div className="w-full flex justify-center">
              {logoUrl ? (
                <div className="h-8 max-w-[50px] flex items-center justify-center">
                  <img
                    src={logoUrl}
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
              collapsed && "hidden",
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
          {filteredNavItems.map(renderNavItem)}
          {renderSection("Assessment Management", filteredAssessmentItems)}
          {renderSection("Content Management", filteredCmsItems)}
          {renderSection("Administration", filteredAdminItems)}
          <div className="my-3 mx-2 border-t border-slate-100 dark:border-slate-800" />
          {filteredSettingsItems.map(renderNavItem)}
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

        {/* User Profile */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div
            className={cn(
              "flex items-center gap-3",
              collapsed ? "justify-center" : "",
            )}
          >
            <Avatar className="h-9 w-9 border border-slate-200 dark:border-slate-700 shadow-sm">
              <AvatarImage src={user?.avatarUrl || ""} />
              <AvatarFallback className="bg-blue-50 dark:bg-blue-950 font-bold text-blue-700 dark:text-blue-300">
                {user?.name?.substring(0, 2).toUpperCase() || "U"}
              </AvatarFallback>
            </Avatar>
            {!collapsed && (
              <div className="flex-1 min-w-0">
                <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                  {user?.name}
                </p>
                <p className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                  {user?.role?.name?.replace("_", " ")}
                </p>
              </div>
            )}
            {!collapsed && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-500/20 dark:hover:text-rose-300"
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
