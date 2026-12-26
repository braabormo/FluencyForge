import { Box, Paper, Text } from '@mantine/core';
import { motion } from 'framer-motion';
import type { MascotPose } from '../types';

interface MascotProps {
  pose: MascotPose;
  size?: number;
  bubble?: string;
  subtle?: boolean;
  animateBounce?: boolean;
}

export function Mascot({
  pose,
  size = 104,
  bubble,
  subtle = false,
  animateBounce = false,
}: MascotProps) {
  if (subtle && !bubble) {
    return null;
  }

  return (
    <Box
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        flexWrap: 'wrap',
      }}
    >
      {!subtle && (
        <motion.div
          key={pose}
          initial={{ scale: 0.88, opacity: 0 }}
          animate={
            animateBounce
              ? { scale: 1, opacity: 1, y: [0, -10, 0, -5, 0] }
              : { scale: 1, opacity: 1, y: [0, -4, 0] }
          }
          transition={
            animateBounce
              ? { duration: 0.75, ease: 'easeOut' }
              : { duration: 3.4, repeat: Infinity, ease: 'easeInOut' }
          }
          style={{ width: size, height: size, flexShrink: 0 }}
        >
          <img
            src={`./mascot/${pose}.png`}
            alt={`فصيح — ${pose}`}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              userSelect: 'none',
              pointerEvents: 'none',
              filter: 'drop-shadow(0 6px 10px rgba(14, 165, 233, 0.16))',
            }}
          />
        </motion.div>
      )}
      {bubble && (
        <Paper
          withBorder
          radius="xl"
          p="sm"
          px="md"
          style={{
            flex: 1,
            minWidth: 200,
            borderWidth: 2,
          }}
        >
          <Text size="sm" fw={700} style={{ lineHeight: 1.6 }}>
            {bubble}
          </Text>
        </Paper>
      )}
    </Box>
  );
}
