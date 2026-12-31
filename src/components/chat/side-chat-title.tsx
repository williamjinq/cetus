"use client";

import { useTranslation } from "@/lib/i18n";
import { useSideChats } from "@/lib/side-chats";

/** A side chat's name: its title, or "Side chat" until it has one. */
export function SideChatTitle({ id }: { id: string | null }) {
  const { t } = useTranslation("chat");
  const title = useSideChats((s) => (id ? s.rows[id]?.title : undefined));
  return <>{title || t("sideChat.title")}</>;
}
