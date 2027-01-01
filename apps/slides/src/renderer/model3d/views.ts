import type { Model3dRotation } from '@genoffice/pptx-engine/model3d'
import type { StringKey } from '../i18n/locale'

const view = (x: number, y: number, z: number): Model3dRotation => ({
  ax: x * 60000,
  ay: y * 60000,
  az: z * 60000,
})

/** PowerPoint's 3D Model Views, in its order, with the angles it turns the model to. */
export const MODEL3D_VIEWS = {
  ribbonModel3dFront: view(0, 0, 0),
  ribbonModel3dLeft: view(0, 90, 0),
  ribbonModel3dTop: view(90, 0, 0),
  ribbonModel3dBack: view(0, 180, 0),
  ribbonModel3dRight: view(0, 270, 0),
  ribbonModel3dBottom: view(270, 0, 0),
  ribbonModel3dAboveFront: view(20, 0, 0),
  ribbonModel3dBelowFront: view(340, 0, 0),
  ribbonModel3dAboveBack: view(340, 180, 0),
  ribbonModel3dBelowBack: view(20, 180, 0),
  ribbonModel3dAboveFrontRight: view(20, 330, 350),
  ribbonModel3dAboveFrontLeft: view(20, 30, 10),
  ribbonModel3dAboveBackRight: view(145, 330, 200),
  ribbonModel3dAboveBackLeft: view(145, 30, 160),
  ribbonModel3dAboveLeft: view(90, 60, 90),
  ribbonModel3dAboveRight: view(90, 300, 270),
  ribbonModel3dBelowLeft: view(270, 60, 270),
  ribbonModel3dBelowRight: view(270, 300, 90),
} as const satisfies Partial<Record<StringKey, Model3dRotation>>

export type Model3dViewName = keyof typeof MODEL3D_VIEWS
export const MODEL3D_VIEW_NAMES = Object.keys(MODEL3D_VIEWS) as Model3dViewName[]

/** The view a model is turned to, or null when it is turned some other way */
export const viewNamed = ({ ax, ay, az }: Model3dRotation): Model3dViewName | null => {
  const full = 360 * 60000
  const same = (a: number, b: number) => (((a - b) % full) + full) % full === 0
  return (
    MODEL3D_VIEW_NAMES.find((name) => {
      const v = MODEL3D_VIEWS[name]
      return same(ax, v.ax) && same(ay, v.ay) && same(az, v.az)
    }) ?? null
  )
}
