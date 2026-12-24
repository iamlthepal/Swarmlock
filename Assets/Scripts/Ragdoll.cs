using System.Collections.Generic; using UnityEngine;
// A dead body handed over to the physics engine: each part falls on its own, held together by joints.
public class Ragdoll {
    readonly List<Rigidbody> parts = new List<Rigidbody>(); public bool frozen; float slow;
    static Rigidbody Solid(Transform t, Bounds b, float mass, float fat = .88f) {
        var c = t.gameObject.AddComponent<BoxCollider>(); c.center = b.center; c.size = b.size * fat; var r = t.gameObject.AddComponent<Rigidbody>(); r.mass = mass; r.interpolation = RigidbodyInterpolation.Interpolate; r.maxDepenetrationVelocity = 2; r.linearDamping = .15f; r.angularDamping = .6f; r.maxAngularVelocity = 14; return r;
    }
    // dir: which way the shot flew. force: about 1 for a pistol, 4 for an explosion. part: 1 head, 2 arm, 3 leg.
    public Ragdoll(Body b, Vector3 dir, float force, int part) {
        Rigidbody torso = null; var limbs = new List<(Rigidbody r, int part)>(); float heavy = b.root.localScale.x * b.root.localScale.x;
        foreach (var x in b.boxes) if (x.part == 0) torso = Solid(x.t, x.b, 40 * heavy, .8f); if (torso == null) { frozen = true; return; }
        foreach (var x in b.boxes) {
            if (x.part == 0 || !x.t.gameObject.activeSelf) continue; x.t.SetParent(b.root, true); var r = Solid(x.t, x.b, (x.part == 3 ? 12 : 5) * heavy); limbs.Add((r, x.part));
            var j = x.t.gameObject.AddComponent<CharacterJoint>(); j.connectedBody = torso; j.anchor = Vector3.zero; j.axis = Vector3.right; j.swingAxis = Vector3.up; j.enableProjection = true;
            void Limit(float lo, float hi, float swing) { j.lowTwistLimit = new SoftJointLimit { limit = lo }; j.highTwistLimit = new SoftJointLimit { limit = hi }; j.swing1Limit = j.swing2Limit = new SoftJointLimit { limit = swing }; }
            if (x.part == 1) Limit(-40, 40, 30); else if (x.part == 2) Limit(-70, 110, 55); else Limit(-75, 45, 28);
        }
        parts.Add(torso); foreach (var l in limbs) parts.Add(l.r);
        for (int i = 0; i < parts.Count; i++) for (int k = i + 1; k < parts.Count; k++) Physics.IgnoreCollision(parts[i].GetComponent<Collider>(), parts[k].GetComponent<Collider>());   // its own parts slide past each other
        bool blast = force > 3.5f; var push = (b.Moving * .8f + dir * force * 1.1f + Vector3.up * (blast ? 4.2f : .5f)) / Mathf.Sqrt(heavy); var spin = Vector3.Cross(Vector3.up, dir) * (part == 3 ? -2.2f : part == 1 ? 3.2f : 1.4f) * (blast ? 1.6f : 1) + Random.insideUnitSphere * (blast ? 5 : 1.6f);
        foreach (var r in parts) { r.linearVelocity = push + Vector3.Cross(spin, r.worldCenterOfMass - torso.worldCenterOfMass) + Random.insideUnitSphere * .4f; r.angularVelocity = spin; }
        foreach (var l in limbs) if (part > 0 && l.part == part) { l.r.linearVelocity += dir * force * 2.4f; if (part != 1) break; }
    }
    public Ragdoll(Transform limb, Bounds b, Vector3 dir) { var r = Solid(limb, b, 5); r.linearVelocity = dir * 1.6f + Vector3.up * 2.4f; r.angularVelocity = Random.insideUnitSphere * 12; parts.Add(r); }
    // Once it lies still it stops costing anything.
    public void Tick(float dt, float age) { if (frozen) return; bool still = true; foreach (var r in parts) if (r.linearVelocity.sqrMagnitude > .02f) { still = false; break; } slow = still ? slow + dt : 0; if (slow > .5f || age > 7) Freeze(); }
    public void Freeze() { if (frozen) return; frozen = true; foreach (var r in parts) { r.interpolation = RigidbodyInterpolation.None; r.isKinematic = true; r.GetComponent<Collider>().enabled = false; } }
}
