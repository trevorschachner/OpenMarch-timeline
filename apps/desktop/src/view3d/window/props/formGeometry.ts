import { ExtrudeGeometry, Shape, Vector2 } from "three";
import type { PropForm } from "@/db-functions/items";
import { formProfile } from "@/items/propForm";

/**
 * A ramp's or stairs' unit solid (`items.form`), fitted to the unit block the instance matrix
 * scales (`writePropMatrix`): 1 m wide on X, centered, 1 m tall with its base on y = 0, and 1 m
 * deep on Z, its high edge at the back (-Z, away from the audience). It is the form's side view
 * (`formProfile`) swept across the width.
 */
export function formGeometry(form: PropForm, steps: number): ExtrudeGeometry {
    // The side view, drawn with the depth across and the height up
    const side = new Shape(
        formProfile(form, steps).map((p) => new Vector2(p.y, p.h)),
    );
    const geometry = new ExtrudeGeometry(side, {
        depth: 1,
        bevelEnabled: false,
        curveSegments: 1,
    });
    // Swept along +Z with the depth on X: a quarter turn puts the depth on +Z and the sweep on
    // -X, then it is centered across the width
    geometry.rotateY(-Math.PI / 2);
    geometry.translate(0.5, 0, 0);
    return geometry;
}
