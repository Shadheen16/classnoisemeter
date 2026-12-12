import type { SceneId } from '../meter-settings';
import { createAurora } from './aurora';
import { createConstellation } from './constellation';
import { createReef } from './reef';
import type { SceneFactory } from './types';

/** Scenes drawn on the shared canvas. The others (traffic, goal) are plain DOM/SVG. */
export const CANVAS_SCENES: Partial<Record<SceneId, SceneFactory>> = {
	aurora: createAurora,
	turtles: createReef,
	calm: createConstellation,
};

export type { Scene, SceneState } from './types';
