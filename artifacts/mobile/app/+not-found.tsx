import { Link, Stack } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useColors } from "@/hooks/useColors";
import { useState } from "react";

export default function NotFoundScreen() {
  const colors = useColors();
  const [focused, setFocused] = useState(false);

  return (
    <>
      <Stack.Screen options={{ title: "Oops!" }} />
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <Text style={[styles.title, { color: colors.foreground }]}>
          This screen doesn&apos;t exist.
        </Text>

        <Link href="/" asChild>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Go to the home screen"
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            style={[
              styles.link,
              {
                borderColor: colors.focus,
                borderWidth: focused ? 2 : 0,
              },
            ]}
          >
            <Text style={[styles.linkText, { color: colors.link }]}>
              Go to home screen!
            </Text>
          </Pressable>
        </Link>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  title: {
    fontSize: 20,
    fontWeight: "bold",
  },
  link: {
    marginTop: 15,
    paddingVertical: 15,
  },
  linkText: {
    fontSize: 14,
  },
});
