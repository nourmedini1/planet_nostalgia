"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function LogoutPage() {
  const router = useRouter();

  useEffect(() => {
    localStorage.removeItem("planet_nostalgia_role");
    localStorage.removeItem("planet_nostalgia_username");
    localStorage.removeItem("planet_nostalgia_email");
    router.replace("/");
  }, [router]);

  return null;
}