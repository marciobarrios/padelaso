import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Icon } from "../components/icon";
import { theme, themedStyles, useColors } from "../theme";

/** Text grows with the phone's setting only a little: the sentence is already large. */
const maxScale = 1.3;

function useSize() {
  return useWindowDimensions().width >= 400 ? 38 : 34;
}

/**
 * The sentence over the Stats tabs («Ranking de [todos] en [T4 2026]»), from a
 * rich message: its plain words wrap one by one around the yellow choices.
 * Screen readers get the choices only, each with its own label.
 */
export function Sentence({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const size = useSize();
  return (
    <View style={styles.sentence}>
      {Children.toArray(children).map((part, index) =>
        isValidElement(part) ? (
          <Fragment key={index}>{part}</Fragment>
        ) : (
          String(part)
            .split(/\s+/)
            .filter(Boolean)
            .map((word, position) => (
              <Text
                key={`${index}:${position}`}
                accessible={false}
                accessibilityElementsHidden
                importantForAccessibility="no"
                maxFontSizeMultiplier={maxScale}
                style={[styles.word, { fontSize: size, lineHeight: size * 1.3 }]}
              >
                {word}
              </Text>
            ))
        ),
      )}
    </View>
  );
}

/** A yellow choice in the sentence. It opens a picker. */
export function SentenceToken({
  children,
  label,
  hint,
  tilt,
  onPress,
}: {
  children: ReactNode;
  label: string;
  hint?: string;
  tilt: "left" | "right";
  onPress: () => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const size = useSize();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [styles.token, pressed ? styles.pressed : styles[tilt]]}
    >
      <Text maxFontSizeMultiplier={maxScale} style={[styles.tokenText, { fontSize: size, lineHeight: size * 1.2 }]}>
        {children}
      </Text>
      <Icon name="chevronDown" color={colors.ink} size={17} strokeWidth={3.2} />
    </Pressable>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    sentence: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 9, rowGap: 6 },
    word: { color: "#ffffff", fontFamily: theme.font.heading },
    token: {
      maxWidth: "100%",
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 2,
      paddingLeft: 10,
      paddingRight: 6,
      borderRadius: 10,
      borderWidth: 2.5,
      borderColor: colors.ink,
      backgroundColor: colors.sun,
      boxShadow: `3px 3px 0 ${colors.ink}`,
    },
    left: { transform: [{ rotate: "-2deg" }] },
    right: { transform: [{ rotate: "1.5deg" }] },
    pressed: { transform: [{ translateX: 2 }, { translateY: 2 }], boxShadow: "none" },
    tokenText: { flexShrink: 1, color: colors.ink, fontFamily: theme.font.heading },
  }),
);
