import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { getCalendars } from "expo-localization";
import { useFormatter, useTranslations } from "use-intl";
import { Icon } from "../components/icon";
import { Sheet } from "../components/sheet";
import { theme, themedStyles, useColors } from "../theme";
import { MAX_DAYS_AGO, monthWeeks, monthsSince } from "./match-day";

/** Picks the match's day from a month at a time, for days the stepper is slow to reach (MAR-460). */
export function DayCalendar({
  visible,
  daysAgo,
  upcoming = false,
  onPick,
  onClose,
}: {
  visible: boolean;
  daysAgo: number;
  /** Offers the coming year (negative `daysAgo`) instead of the past one, to schedule a match. */
  upcoming?: boolean;
  onPick: (daysAgo: number) => void;
  onClose: () => void;
}) {
  const t = useTranslations("native.record");
  return (
    <Sheet visible={visible} title={t("day")} onClose={onClose}>
      {/* The sheet mounts its content each time it opens, so it starts on the chosen day's month. */}
      <Month daysAgo={daysAgo} upcoming={upcoming} onPick={onPick} />
    </Sheet>
  );
}

function Month({ daysAgo, upcoming, onPick }: { daysAgo: number; upcoming: boolean; onPick: (daysAgo: number) => void }) {
  const styles = useStyles();
  const t = useTranslations("native.record");
  const format = useFormatter();
  // A match being edited may be older than the days that can be picked.
  const [oldest, newest] = upcoming ? [0, -MAX_DAYS_AGO] : [MAX_DAYS_AGO, 0];
  const [monthsAgo, setMonthsAgo] = useState(() => monthsSince(Math.max(newest, Math.min(daysAgo, oldest))));
  // expo-localization counts from 1, Sunday.
  const firstWeekday = (getCalendars()[0]?.firstWeekday ?? 2) - 1;
  const weeks = monthWeeks(monthsAgo, firstWeekday);
  const inMonth = weeks[1][0]!.date;
  return (
    <View style={styles.calendar}>
      <View style={styles.header}>
        <Arrow
          label={t("earlierMonth")}
          icon="chevronLeft"
          disabled={monthsAgo >= monthsSince(oldest)}
          onPress={() => setMonthsAgo(monthsAgo + 1)}
        />
        <Text style={styles.month} accessibilityLiveRegion="polite">
          {format.dateTime(inMonth, { month: "long", year: "numeric", timeZone: "UTC" })}
        </Text>
        <Arrow
          label={t("laterMonth")}
          icon="chevronRight"
          disabled={monthsAgo <= monthsSince(newest)}
          onPress={() => setMonthsAgo(monthsAgo - 1)}
        />
      </View>
      {/* Each day's label says its weekday. */}
      <View style={styles.week} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {weeks[1].map((day) => (
          <Text key={day!.date.getTime()} style={styles.weekday}>
            {format.dateTime(day!.date, { weekday: "narrow", timeZone: "UTC" })}
          </Text>
        ))}
      </View>
      <View style={styles.weeks}>
        {weeks.map((week, row) => (
          <View key={row} style={styles.week}>
            {week.map((day, column) => {
              if (!day) return <View key={column} style={styles.day} />;
              const selected = day.daysAgo === daysAgo;
              const disabled = day.daysAgo < newest || day.daysAgo > oldest;
              return (
                <Pressable
                  key={column}
                  accessibilityRole="button"
                  accessibilityLabel={format.dateTime(day.date, {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                    timeZone: "UTC",
                  })}
                  accessibilityState={{ selected, disabled }}
                  disabled={disabled}
                  onPress={() => onPick(day.daysAgo)}
                  style={({ pressed }) => [
                    styles.day,
                    day.daysAgo === 0 && styles.today,
                    selected && styles.selected,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.dayText, disabled && styles.disabledText, selected && styles.selectedText]}>
                    {day.date.getUTCDate()}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

function Arrow({
  label,
  icon,
  disabled,
  onPress,
}: {
  label: string;
  icon: "chevronLeft" | "chevronRight";
  disabled: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.arrow, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <Icon name={icon} color={colors.text} size={22} />
    </Pressable>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    calendar: { width: "100%", maxWidth: 420, alignSelf: "center", gap: theme.space.xs },
    header: { flexDirection: "row", alignItems: "center" },
    month: { flex: 1, textAlign: "center", color: colors.text, fontFamily: theme.font.bold, fontSize: 17, lineHeight: 24 },
    arrow: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
    week: { flexDirection: "row" },
    // Always room for six weeks: the sheet sits at the bottom on Android, so a taller month would move the arrows.
    weeks: { minHeight: 6 * 46 },
    weekday: { flex: 1, textAlign: "center", color: colors.muted, fontFamily: theme.font.semibold, fontSize: 13, lineHeight: 20 },
    day: {
      flex: 1,
      height: 46,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: theme.control,
      borderWidth: 2,
      borderColor: "transparent",
    },
    today: { borderColor: colors.border },
    selected: { backgroundColor: colors.sun, borderColor: colors.ink },
    dayText: { color: colors.text, fontFamily: theme.font.bold, fontSize: 16, lineHeight: 22 },
    selectedText: { color: colors.ink },
    disabledText: { color: colors.muted, fontFamily: theme.font.body, opacity: 0.5 },
    pressed: { opacity: 0.6 },
    disabled: { opacity: 0.35 },
  }),
);
