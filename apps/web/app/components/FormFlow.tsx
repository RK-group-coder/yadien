'use client';

import { useEffect } from 'react';
import { installFormFlow } from './keyboardFormFlow';

export default function FormFlow() {
  useEffect(installFormFlow, []);
  return null;
}
