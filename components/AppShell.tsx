"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Icon, { type IconName } from "./Icon";
import { isIosSafariBrowser } from "@/lib/ios-save";

const PWA_TIP_STORAGE_KEY = "idphoto_pwa_tip_hidden";

const NAV_ITEMS: ReadonlyArray<{ href: string; label: string; icon: IconName }> = [
  { href: "/create", label: "制作", icon: "plus" },
  { href: "/jobs", label: "任务", icon: "queue" },
  { href: "/results", label: "照片", icon: "photo" },
  { href: "/print", label: "打印", icon: "printer" },
];

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const [showInstallTip, setShowInstallTip] = useState(false);

  useEffect(() => {
    try {
      if (isIosSafariBrowser() && window.localStorage.getItem(PWA_TIP_STORAGE_KEY) !== "1") {
        setShowInstallTip(true);
      }
    } catch {
      // Ignore storage access errors in private browsing.
    }
  }, []);

  function dismissInstallTip() {
    setShowInstallTip(false);
    try {
      window.localStorage.setItem(PWA_TIP_STORAGE_KEY, "1");
    } catch {
      // Ignore storage access errors.
    }
  }

  async function logout() {
    setLoggingOut(true);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (response.ok) router.push("/login");
    } finally {
      setLoggingOut(false);
    }
  }

  const tabs = NAV_ITEMS.map(({ href, label, icon }) => {
    const active = pathname.startsWith(href);
    return (
      <Link key={href} href={href} className={active ? "nav-tab active" : "nav-tab"} aria-current={active ? "page" : undefined}>
        <Icon name={icon} />
        <span>{label}</span>
      </Link>
    );
  });

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/create" className="brand-wrap" aria-label="证件照工坊首页">
            <span className="brand-mark">
              <Icon name="camera" width="22" height="22" />
            </span>
            <span>
              <strong className="brand">证件照工坊</strong>
              <small className="brand-sub">Portrait Studio</small>
            </span>
          </Link>
          <nav className="nav-tabs" aria-label="主导航">
            {tabs}
          </nav>
          <button className="logout-button" onClick={logout} disabled={loggingOut} aria-label="退出登录">
            <Icon name="logout" />
            <span>{loggingOut ? "退出中" : "退出登录"}</span>
          </button>
        </div>
      </header>

      {showInstallTip && (
        <div className="ios-install-banner" role="region" aria-label="添加到主屏幕提示">
          <span className="ios-install-icon" aria-hidden="true">
            <Icon name="share" size={16} />
          </span>
          <p>
            <strong>添加到主屏幕：</strong>点 Safari 底部「分享」→「添加到主屏幕」，像原生 App 一样全屏使用
          </p>
          <button type="button" className="icon-button ios-install-close" aria-label="关闭添加到主屏幕提示" onClick={dismissInstallTip}>
            <Icon name="close" size={16} />
          </button>
        </div>
      )}

      <main className="page-content">{children}</main>
      <footer className="footer">
        <span>证件照工坊</span>
        <span>让每一张照片，刚刚好。</span>
      </footer>
      <nav className="mobile-tabs" aria-label="手机主导航">
        {tabs}
      </nav>
    </div>
  );
}
