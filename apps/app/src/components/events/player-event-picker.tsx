"use client";

import { useTranslations } from "next-intl";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Player, PlayerId, MatchEventType } from "@padelaso/domain/types";
import { PlayerChoices } from "./player-choices";
import { getEventConfig } from "@padelaso/domain/events";
import { useMessage } from "@/i18n/message";

interface PlayerEventPickerProps {
  open: boolean;
  onClose: () => void;
  eventType: MatchEventType | null;
  players: Player[];
  onSelect: (playerId: PlayerId) => void;
}

export function PlayerEventPicker({
  open,
  onClose,
  eventType,
  players,
  onSelect,
}: PlayerEventPickerProps) {
  const t = useTranslations("matches");
  const m = useMessage();
  const config = eventType ? getEventConfig(eventType) : null;

  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle className="text-center">
            {config && `${config.emoji} ${m(config.label)}`}
          </DrawerTitle>
        </DrawerHeader>
        <div className="px-4 pb-8">
          <p className="text-sm text-muted-foreground text-center mb-4">
            {t("who")}
          </p>
          <PlayerChoices
            groups={[{ players }]}
            onSelect={(id) => {
              onSelect(id);
              onClose();
            }}
          />
        </div>
      </DrawerContent>
    </Drawer>
  );
}
