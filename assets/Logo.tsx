import React from 'react';
import { View, Text, StyleSheet, ViewStyle } from 'react-native';
import Svg, {
  Rect,
  Path,
  G,
  Defs,
  LinearGradient,
  RadialGradient,
  Stop,
} from 'react-native-svg';

/**
 * Splitify brand mark — a split coin (two shares).
 *
 * Usage:
 *   <SplitifyMark size={40} />                     // just the badge (green tile + coin)
 *   <SplitifyMark size={40} variant="plain" />     // coin only, transparent background
 *   <SplitifyLogo height={36} />                   // badge + "Splitify" wordmark
 *   <SplitifyLogo height={36} tint="light" />      // white text (for dark backgrounds)
 */

type Variant = 'badge' | 'plain';

export const SplitifyColors = {
  emeraldTop: '#18C793',
  emeraldBottom: '#048A5E',
  emerald: '#10B981',
  emeraldDeep: '#059669',
  mint: '#C9F7E1',
  ink: '#0B1220',
  white: '#FFFFFF',
};

function Coin({ s }: { s: number }) {
  // Geometry defined on a 100x100 grid, scaled by `s`.
  const k = s / 100;
  const cx = 50 * k;
  const cy = 50 * k;
  const r = 30 * k;
  const top = cy - r;
  const bot = cy + r;
  const ox = 3 * k;
  const oy = 2 * k;
  return (
    <G rotation={-14} origin={`${cx}, ${cy}`}>
      {/* back share (mint) */}
      <Path
        d={`M${cx} ${top} A${r} ${r} 0 0 1 ${cx} ${bot} L${cx} ${top} Z`}
        fill="url(#splitMint)"
        translateX={ox}
        translateY={oy}
      />
      {/* front share (white) */}
      <Path
        d={`M${cx} ${top} A${r} ${r} 0 0 0 ${cx} ${bot} L${cx} ${top} Z`}
        fill="url(#splitWhite)"
        translateX={-ox}
        translateY={-oy}
      />
    </G>
  );
}

export function SplitifyMark({
  size = 40,
  variant = 'badge',
  style,
}: {
  size?: number;
  variant?: Variant;
  style?: ViewStyle;
}) {
  const rx = size * 0.25;
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={style}>
      <Defs>
        <LinearGradient id="splitBg" x1="0" y1="0" x2="0.35" y2="1">
          <Stop offset="0" stopColor={SplitifyColors.emeraldTop} />
          <Stop offset="1" stopColor={SplitifyColors.emeraldBottom} />
        </LinearGradient>
        <RadialGradient id="splitGlow" cx="0.3" cy="0.2" r="0.95">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.2" />
          <Stop offset="0.55" stopColor="#FFFFFF" stopOpacity="0" />
        </RadialGradient>
        <LinearGradient id="splitMint" x1="0" y1="0" x2="1" y2="0.15">
          <Stop offset="0" stopColor="#8CE9BC" />
          <Stop offset="1" stopColor="#DFFBEC" />
        </LinearGradient>
        <LinearGradient id="splitWhite" x1="0.15" y1="0" x2="0.7" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" />
          <Stop offset="1" stopColor="#EDF7F1" />
        </LinearGradient>
      </Defs>

      {variant === 'badge' && (
        <>
          <Rect width={size} height={size} rx={rx} fill="url(#splitBg)" />
          <Rect width={size} height={size} rx={rx} fill="url(#splitGlow)" />
        </>
      )}
      <Coin s={size} />
    </Svg>
  );
}

export function SplitifyLogo({
  height = 36,
  tint = 'dark',
  style,
}: {
  height?: number;
  tint?: 'dark' | 'light';
  style?: ViewStyle;
}) {
  const badge = height; // badge is a square the same height as the wordmark cap
  const fontSize = height * 0.82;
  return (
    <View style={[styles.row, style]}>
      <SplitifyMark size={badge} />
      <Text
        style={[
          styles.wordmark,
          {
            fontSize,
            marginLeft: height * 0.28,
            color: tint === 'light' ? SplitifyColors.white : SplitifyColors.ink,
          },
        ]}
      >
        Splitify
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  wordmark: {
    // Swap for your brand font once loaded, e.g. 'Inter_700Bold'
    fontWeight: '700',
    letterSpacing: -1,
    includeFontPadding: false,
  },
});

export default SplitifyLogo;
