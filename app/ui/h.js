// Latent: Preact + htm + signals in one import.
import {h, render, Fragment, createPortal, createRef} from 'preact';
import htm from 'htm';
export const html = htm.bind(h);
export {h, render, Fragment, createPortal, createRef};
export {useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useReducer} from 'preact/hooks';
export {signal, computed, effect, batch, untracked, useSignal, useComputed, useSignalEffect} from '@preact/signals';
