#!/usr/bin/env python3
"""
1850s Maritime Dockyard Props — Procedural Chunky 3D Mesh Builder & GLB 2.0 Exporter.

Builds 6 stylized chunky hand-painted (Sea of Thieves style) 1850s dock props
matching dock1850s/assets/concepts/dock_props_concept.jpg and embeds the
Nano Banana painterly PBR textures (albedo + normal + metallicRoughness) directly
into self-contained binary .glb files.

Pure Python 3 stdlib — zero external dependencies.
"""

import json
import math
import os
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEX_DIR = ROOT / "assets" / "textures"
OUT_DIR = ROOT / "assets" / "models"


# =============================================================================
# Vector Math Helpers
# =============================================================================

def v_add(a, b):
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])

def v_sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])

def v_mul(a, s):
    return (a[0] * s, a[1] * s, a[2] * s)

def v_dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

def v_cross(a, b):
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )

def v_len(a):
    return math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2])

def v_norm(a):
    l = v_len(a)
    if l < 1e-12:
        return (0.0, 1.0, 0.0)
    return (a[0] / l, a[1] / l, a[2] / l)

def rot_x(p, a):
    c, s = math.cos(a), math.sin(a)
    return (p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c)

def rot_y(p, a):
    c, s = math.cos(a), math.sin(a)
    return (p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c)

def rot_z(p, a):
    c, s = math.cos(a), math.sin(a)
    return (p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2])

def xform_point(p, pos=(0, 0, 0), rot=(0, 0, 0)):
    q = rot_x(p, rot[0])
    q = rot_y(q, rot[1])
    q = rot_z(q, rot[2])
    return (q[0] + pos[0], q[1] + pos[1], q[2] + pos[2])

def xform_vec(v, rot=(0, 0, 0)):
    q = rot_x(v, rot[0])
    q = rot_y(q, rot[1])
    q = rot_z(q, rot[2])
    return v_norm(q)

def clamp(x, lo, hi):
    return lo if x < lo else (hi if x > hi else x)


# =============================================================================
# Mesh Primitive Collector (grouped by material name)
# =============================================================================

class PrimitiveBuilder:
    def __init__(self, material_name):
        self.material = material_name
        self.positions = []   # [(x, y, z), ...]
        self.normals = []     # [(nx, ny, nz), ...]
        self.uvs = []         # [(u, v), ...]
        self.colors = []      # [(r, g, b, a), ...]
        self.indices = []     # [i0, i1, i2, ...]

    def add_vertex(self, pos, normal, uv, color=(1.0, 1.0, 1.0, 1.0)):
        idx = len(self.positions)
        self.positions.append(pos)
        self.normals.append(v_norm(normal))
        self.uvs.append(uv)
        self.colors.append(color)
        return idx

    def add_tri(self, i0, i1, i2):
        self.indices.extend((i0, i1, i2))

    def add_quad(self, i0, i1, i2, i3):
        self.indices.extend((i0, i1, i2, i0, i2, i3))


class PropMesh:
    def __init__(self, name):
        self.name = name
        self.prims = {}

    def prim(self, material_name):
        if material_name not in self.prims:
            self.prims[material_name] = PrimitiveBuilder(material_name)
        return self.prims[material_name]

    def transform_all(self, pos=(0, 0, 0), rot=(0, 0, 0)):
        for p in self.prims.values():
            p.positions = [xform_point(v, pos, rot) for v in p.positions]
            p.normals = [xform_vec(n, rot) for n in p.normals]

    def ground_to_zero(self):
        min_y = min(v[1] for p in self.prims.values() for v in p.positions)
        for p in self.prims.values():
            p.positions = [(v[0], v[1] - min_y, v[2]) for v in p.positions]

    def stats(self):
        verts = sum(len(p.positions) for p in self.prims.values())
        tris = sum(len(p.indices) // 3 for p in self.prims.values())
        return verts, tris

    # -------------------------------------------------------------------------
    # Chunky Stylized Beveled Box (chamfered 12 edges + planar UVs + vertex AO)
    # -------------------------------------------------------------------------
    def add_beveled_box(
        self,
        mat,
        size,
        pos=(0, 0, 0),
        rot=(0, 0, 0),
        bevel=0.015,
        uv_scale=1.0,
        uv_offset=(0.0, 0.0),
        uv_rotate=False,
        color=(1.0, 1.0, 1.0),
        ao_bottom=0.84,
        ao_top=1.04,
        taper_x=0.0,
        taper_z=0.0,
        warp_fn=None,
    ):
        """
        Creates a chunky chamfered box by subdividing each face into a 3x3 grid
        with bevel bands near edges and smooth chamfered corners.
        """
        pb = self.prim(mat)
        hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
        bx = min(bevel, hx * 0.42)
        by = min(bevel, hy * 0.42)
        bz = min(bevel, hz * 0.42)

        def eval_local(u, v, face):
            # u, v in [-1, 1] mapped to bevel stops
            # Map stops: -1, -(1-b), +(1-b), +1
            def map_axis(t, h, b):
                if abs(t) < 0.999:
                    return t * (h - b)
                return math.copysign(h, t)

            # Face definitions: (u_axis, v_axis, n_axis, sign)
            if face == 0:   # +Z
                x, y, z = map_axis(u, hx, bx), map_axis(v, hy, by), hz
                if abs(u) > 0.999 or abs(v) > 0.999:
                    z -= bz * (0.65 if (abs(u) > 0.999 and abs(v) > 0.999) else 0.55)
            elif face == 1: # -Z
                x, y, z = map_axis(-u, hx, bx), map_axis(v, hy, by), -hz
                if abs(u) > 0.999 or abs(v) > 0.999:
                    z += bz * (0.65 if (abs(u) > 0.999 and abs(v) > 0.999) else 0.55)
            elif face == 2: # +X
                x, y, z = hx, map_axis(v, hy, by), map_axis(-u, hz, bz)
                if abs(u) > 0.999 or abs(v) > 0.999:
                    x -= bx * (0.65 if (abs(u) > 0.999 and abs(v) > 0.999) else 0.55)
            elif face == 3: # -X
                x, y, z = -hx, map_axis(v, hy, by), map_axis(u, hz, bz)
                if abs(u) > 0.999 or abs(v) > 0.999:
                    x += bx * (0.65 if (abs(u) > 0.999 and abs(v) > 0.999) else 0.55)
            elif face == 4: # +Y
                x, y, z = map_axis(u, hx, bx), hy, map_axis(-v, hz, bz)
                if abs(u) > 0.999 or abs(v) > 0.999:
                    y -= by * (0.65 if (abs(u) > 0.999 and abs(v) > 0.999) else 0.55)
            else:           # -Y
                x, y, z = map_axis(u, hx, bx), -hy, map_axis(v, hz, bz)
                if abs(u) > 0.999 or abs(v) > 0.999:
                    y += by * (0.65 if (abs(u) > 0.999 and abs(v) > 0.999) else 0.55)

            # Optional taper along Y
            ty = (y / max(hy, 1e-6)) * 0.5 + 0.5
            x *= (1.0 + taper_x * (ty - 0.5))
            z *= (1.0 + taper_z * (ty - 0.5))
            if warp_fn is not None:
                x, y, z = warp_fn(x, y, z)
            return (x, y, z)

        stops = (-1.0, -0.998, 0.998, 1.0)
        for face in range(6):
            grid_p = [[eval_local(u, v, face) for u in stops] for v in stops]
            grid_idx = [[0] * 4 for _ in range(4)]

            for j in range(4):
                for i in range(4):
                    lp = grid_p[j][i]
                    # Compute local normal from neighboring grid points
                    il = max(0, i - 1)
                    ir = min(3, i + 1)
                    jd = max(0, j - 1)
                    ju = min(3, j + 1)
                    du = v_sub(grid_p[j][ir], grid_p[j][il])
                    dv = v_sub(grid_p[ju][i], grid_p[jd][i])
                    ln = v_norm(v_cross(du, dv))

                    # Planar UV based on face
                    if face in (0, 1):
                        u_coord = (lp[0] * (1 if face == 0 else -1)) * uv_scale + 0.5 + uv_offset[0]
                        v_coord = 0.5 - lp[1] * uv_scale + uv_offset[1]
                    elif face in (2, 3):
                        u_coord = (lp[2] * (-1 if face == 2 else 1)) * uv_scale + 0.5 + uv_offset[0]
                        v_coord = 0.5 - lp[1] * uv_scale + uv_offset[1]
                    else:
                        u_coord = lp[0] * uv_scale + 0.5 + uv_offset[0]
                        v_coord = (lp[2] * (-1 if face == 4 else 1)) * uv_scale + 0.5 + uv_offset[1]

                    if uv_rotate:
                        u_coord, v_coord = v_coord, u_coord

                    # Stylized top/bottom gradient + subtle bevel highlight
                    ty = clamp((lp[1] / max(hy, 1e-6)) * 0.5 + 0.5, 0.0, 1.0)
                    shade = ao_bottom + (ao_top - ao_bottom) * ty
                    if i in (0, 3) or j in (0, 3):
                        shade *= 1.05  # Sea of Thieves subtle edge-wear highlight!
                    vc = (
                        clamp(color[0] * shade, 0.0, 1.0),
                        clamp(color[1] * shade, 0.0, 1.0),
                        clamp(color[2] * shade, 0.0, 1.0),
                        1.0,
                    )
                    wp = xform_point(lp, pos, rot)
                    wn = xform_vec(ln, rot)
                    grid_idx[j][i] = pb.add_vertex(wp, wn, (u_coord, v_coord), vc)

            for j in range(3):
                for i in range(3):
                    pb.add_quad(
                        grid_idx[j][i],
                        grid_idx[j][i + 1],
                        grid_idx[j + 1][i + 1],
                        grid_idx[j + 1][i],
                    )

    # -------------------------------------------------------------------------
    # Flat Textured Quad Panel (perfect 0..1 UV mapping for stenciled panels)
    # -------------------------------------------------------------------------
    def add_panel_quad(
        self,
        mat,
        width,
        height,
        pos=(0, 0, 0),
        rot=(0, 0, 0),
        uv_rect=(0.0, 0.0, 1.0, 1.0),
        color=(0.94, 0.92, 0.89),
    ):
        pb = self.prim(mat)
        hw, hh = width * 0.5, height * 0.5
        u0, v0, u1, v1 = uv_rect
        pts = [(-hw, -hh, 0.0), (hw, -hh, 0.0), (hw, hh, 0.0), (-hw, hh, 0.0)]
        uvs = [(u0, v1), (u1, v1), (u1, v0), (u0, v0)]
        # Slight vertical crevice AO (darker near edges where recessed behind frame)
        shades = [0.82, 0.82, 0.95, 0.95]
        wn = xform_vec((0.0, 0.0, 1.0), rot)
        idxs = []
        for p, uv, sh in zip(pts, uvs, shades):
            wp = xform_point(p, pos, rot)
            vc = (clamp(color[0] * sh, 0, 1), clamp(color[1] * sh, 0, 1), clamp(color[2] * sh, 0, 1), 1.0)
            idxs.append(pb.add_vertex(wp, wn, uv, vc))
        pb.add_quad(idxs[0], idxs[1], idxs[2], idxs[3])

    # -------------------------------------------------------------------------
    # Lathed Surface of Revolution (profile = [(r, y, v_uv, shade), ...])
    # -------------------------------------------------------------------------
    def add_lathe(
        self,
        mat,
        profile,
        segments=24,
        pos=(0, 0, 0),
        rot=(0, 0, 0),
        u_scale=1.0,
        color=(1.0, 1.0, 1.0),
        flat_ring=False,
        wobble_amp=0.0,
        wobble_freq=5,
        cap_bottom=False,
        cap_top=False,
        cap_uv_scale=1.0,
    ):
        """
        profile: list of (radius, y, v_coord, shade) ordered from bottom to top.
        Outward normal points away from Y axis when y increases along profile.
        """
        pb = self.prim(mat)
        n_prof = len(profile)

        # Compute 2D profile normals (dr, dy) -> outward normal (dy, -dr)
        prof_normals = []
        for k in range(n_prof):
            k0 = max(0, k - 1)
            k1 = min(n_prof - 1, k + 1)
            dr = profile[k1][0] - profile[k0][0]
            dy = profile[k1][1] - profile[k0][1]
            ln = math.sqrt(dr * dr + dy * dy)
            if ln < 1e-8:
                prof_normals.append((1.0, 0.0))
            else:
                prof_normals.append((dy / ln, -dr / ln))

        ring_idx = []
        for k, (r, y, v_uv, shade) in enumerate(profile):
            nr, ny = prof_normals[k]
            row = []
            for s in range(segments + 1):
                frac = s / segments
                ang = frac * math.tau
                ca, sa = math.cos(ang), math.sin(ang)
                wob = 1.0 + wobble_amp * math.sin(ang * wobble_freq + y * 5.0)
                rr = max(0.0, r * wob)
                lp = (rr * ca, y, rr * sa)
                ln = (nr * ca, ny, nr * sa)
                wp = xform_point(lp, pos, rot)
                wn = xform_vec(ln, rot)
                vc = (
                    clamp(color[0] * shade, 0.0, 1.0),
                    clamp(color[1] * shade, 0.0, 1.0),
                    clamp(color[2] * shade, 0.0, 1.0),
                    1.0,
                )
                row.append(pb.add_vertex(wp, wn, (frac * u_scale, v_uv), vc))
            ring_idx.append(row)

        for k in range(n_prof - 1):
            for s in range(segments):
                # Counter-clockwise outward facing for +X -> +Z revolution (cos, sin):
                # Notice as angle increases from +X toward +Z, tangent is (-sin, 0, cos).
                # Upward tangent is (0, +1, 0). (-sin, 0, cos) x (0, 1, 0) = (-cos, 0, -sin) INWARD!
                # So outward winding is (k, s) -> (k+1, s) -> (k+1, s+1) -> (k, s+1)
                pb.add_quad(
                    ring_idx[k][s],
                    ring_idx[k + 1][s],
                    ring_idx[k + 1][s + 1],
                    ring_idx[k][s + 1],
                )

        if cap_bottom and profile[0][0] > 1e-5:
            r0, y0, _, sh0 = profile[0]
            self.add_disk(mat, r0, y0, segments, pos, rot, top=False, uv_scale=cap_uv_scale, color=color, shade=sh0 * 0.85)
        if cap_top and profile[-1][0] > 1e-5:
            r1, y1, _, sh1 = profile[-1]
            self.add_disk(mat, r1, y1, segments, pos, rot, top=True, uv_scale=cap_uv_scale, color=color, shade=sh1)

    def add_disk(self, mat, radius, y, segments=24, pos=(0, 0, 0), rot=(0, 0, 0), top=True, uv_scale=1.0, color=(1, 1, 1), shade=1.0):
        pb = self.prim(mat)
        ln = (0.0, 1.0, 0.0) if top else (0.0, -1.0, 0.0)
        wn = xform_vec(ln, rot)
        vc = (clamp(color[0] * shade, 0, 1), clamp(color[1] * shade, 0, 1), clamp(color[2] * shade, 0, 1), 1.0)
        center = pb.add_vertex(xform_point((0.0, y, 0.0), pos, rot), wn, (0.5, 0.5), vc)
        rim = []
        for s in range(segments + 1):
            ang = (s / segments) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            lp = (radius * ca, y, radius * sa)
            u = 0.5 + 0.5 * ca * uv_scale
            v = 0.5 + 0.5 * sa * uv_scale
            rim.append(pb.add_vertex(xform_point(lp, pos, rot), wn, (u, v), vc))
        for s in range(segments):
            if top:
                # Top normal +Y: as ang increases (+X -> +Z), (c, rim[s+1], rim[s]) gives +Y
                pb.add_tri(center, rim[s + 1], rim[s])
            else:
                pb.add_tri(center, rim[s], rim[s + 1])

    # -------------------------------------------------------------------------
    # Swept Tube Along Arbitrary 3D Polyline (with optional radius list & caps)
    # -------------------------------------------------------------------------
    def add_tube(
        self,
        mat,
        points,
        radii,
        radial_segments=12,
        closed=False,
        u_scale=1.0,
        v_scale=4.0,
        swap_uv=False,
        v_band=None,
        color=(1.0, 1.0, 1.0),
        shade_fn=None,
        cap_ends=True,
        cross_section=None,
    ):
        """
        Sweeps a circular or custom 2D cross-section along 3D polyline `points`.
        radii: float or list of floats matching len(points).
        cross_section: optional list of (cx, cy) unit offsets (closed loop without repeating first).
        """
        pb = self.prim(mat)
        n = len(points)
        if n < 2:
            return
        if isinstance(radii, (int, float)):
            radii = [float(radii)] * n

        if cross_section is None:
            cs = [(math.cos(i * math.tau / radial_segments), math.sin(i * math.tau / radial_segments)) for i in range(radial_segments)]
        else:
            cs = cross_section
            radial_segments = len(cs)

        # Compute parallel-transport frames (Bishop frames) for twist-free sweeps
        tangents = []
        for i in range(n):
            if closed:
                p_prev = points[(i - 1) % n]
                p_next = points[(i + 1) % n]
            else:
                p_prev = points[max(0, i - 1)]
                p_next = points[min(n - 1, i + 1)]
            tangents.append(v_norm(v_sub(p_next, p_prev)))

        # Initial normal perpendicular to tangent[0]
        t0 = tangents[0]
        ref = (0.0, 1.0, 0.0) if abs(t0[1]) < 0.85 else (1.0, 0.0, 0.0)
        n0 = v_norm(v_cross(t0, ref))
        b0 = v_norm(v_cross(t0, n0))

        frames = [(t0, n0, b0)]
        for i in range(1, n):
            ti = tangents[i]
            _, prev_n, _ = frames[-1]
            # Project prev_n orthogonal to ti
            proj = v_sub(prev_n, v_mul(ti, v_dot(prev_n, ti)))
            if v_len(proj) < 1e-6:
                ref = (0.0, 1.0, 0.0) if abs(ti[1]) < 0.85 else (1.0, 0.0, 0.0)
                ni = v_norm(v_cross(ti, ref))
            else:
                ni = v_norm(proj)
            bi = v_norm(v_cross(ti, ni))
            frames.append((ti, ni, bi))

        # Cumulative arc length for UV
        arc = [0.0]
        for i in range(1, n):
            arc.append(arc[-1] + v_len(v_sub(points[i], points[i - 1])))

        rings = []
        loop_count = n + 1 if closed else n
        for idx_loop in range(loop_count):
            i = idx_loop % n
            p = points[i]
            r = radii[i]
            t, nf, bf = frames[i]
            s_len = arc[i] if idx_loop < n else (arc[-1] + v_len(v_sub(points[0], points[-1])))
            row = []
            for j in range(radial_segments + 1):
                cx, cy = cs[j % radial_segments]
                offset_dir = v_add(v_mul(nf, cx), v_mul(bf, cy))
                wp = v_add(p, v_mul(offset_dir, r))
                wn = v_norm(offset_dir)
                sh = shade_fn(i, n, wp, wn) if shade_fn else (0.88 + 0.16 * max(0.0, wn[1]))
                vc = (clamp(color[0] * sh, 0, 1), clamp(color[1] * sh, 0, 1), clamp(color[2] * sh, 0, 1), 1.0)
                u = (j / radial_segments) * u_scale
                v = s_len * v_scale
                if swap_uv:
                    # Run wood grain longitudinally along tube length, sampled inside a clean single-plank V band
                    u_out = v
                    if v_band is not None:
                        v_out = v_band[0] + (j / radial_segments) * (v_band[1] - v_band[0])
                    else:
                        v_out = u
                    uv_pair = (u_out, v_out)
                else:
                    uv_pair = (u, v)
                row.append(pb.add_vertex(wp, wn, uv_pair, vc))
            rings.append(row)

        # Check winding via first quad normal vs radial offset
        for i in range(len(rings) - 1):
            for j in range(radial_segments):
                a = rings[i][j]
                b = rings[i + 1][j]
                c = rings[i + 1][j + 1]
                d = rings[i][j + 1]
                # Cross check orientation: (nf x bf = t), so moving along t (i->i+1) and along cs (j->j+1):
                # (b - a) x (d - a) = t x (-sin*nf + cos*bf) = -sin*bf - cos*nf = INWARD!
                # Therefore outward winding is (a, d, c, b)!
                pb.add_quad(a, d, c, b)

        if cap_ends and not closed:
            # Start cap (normal -t[0])
            p0, r0 = points[0], radii[0]
            if r0 > 1e-5:
                t_s, nf_s, bf_s = frames[0]
                wn_s = v_mul(t_s, -1.0)
                vc = (clamp(color[0] * 0.85, 0, 1), clamp(color[1] * 0.85, 0, 1), clamp(color[2] * 0.85, 0, 1), 1.0)
                c_idx = pb.add_vertex(p0, wn_s, (0.5, 0.5), vc)
                cap_r = []
                for j in range(radial_segments + 1):
                    cx, cy = cs[j % radial_segments]
                    wp = v_add(p0, v_mul(v_add(v_mul(nf_s, cx), v_mul(bf_s, cy)), r0))
                    cap_r.append(pb.add_vertex(wp, wn_s, (0.5 + 0.4 * cx, 0.5 + 0.4 * cy), vc))
                for j in range(radial_segments):
                    pb.add_tri(c_idx, cap_r[j + 1], cap_r[j])

            # End cap (normal +t[-1])
            p1, r1 = points[-1], radii[-1]
            if r1 > 1e-5:
                t_e, nf_e, bf_e = frames[-1]
                wn_e = t_e
                vc = (clamp(color[0] * 0.92, 0, 1), clamp(color[1] * 0.92, 0, 1), clamp(color[2] * 0.92, 0, 1), 1.0)
                c_idx = pb.add_vertex(p1, wn_e, (0.5, 0.5), vc)
                cap_r = []
                for j in range(radial_segments + 1):
                    cx, cy = cs[j % radial_segments]
                    wp = v_add(p1, v_mul(v_add(v_mul(nf_e, cx), v_mul(bf_e, cy)), r1))
                    cap_r.append(pb.add_vertex(wp, wn_e, (0.5 + 0.4 * cx, 0.5 + 0.4 * cy), vc))
                for j in range(radial_segments):
                    pb.add_tri(c_idx, cap_r[j], cap_r[j + 1])

    # -------------------------------------------------------------------------
    # Chunky Faceted Iron Rivet / Bolt Head (Sea of Thieves signature detail!)
    # -------------------------------------------------------------------------
    def add_rivet(self, mat, pos, normal, radius=0.016, height=0.012, sides=6, color=(0.95, 0.97, 1.0)):
        """Places a chunky domed faceted rivet oriented along `normal`."""
        n = v_norm(normal)
        # Find euler rot mapping +Y to n
        if abs(n[1]) > 0.999:
            rot = (0.0 if n[1] > 0 else math.pi, 0.0, 0.0)
        else:
            # Build orthonormal basis directly instead of euler to avoid gimbal quirks
            ref = (0.0, 1.0, 0.0) if abs(n[1]) < 0.9 else (1.0, 0.0, 0.0)
            tx = v_norm(v_cross(ref, n))
            tz = v_norm(v_cross(n, tx))
            pb = self.prim(mat)
            prof = [
                (radius * 1.08, 0.0, 0.0, 0.78),
                (radius * 0.98, height * 0.52, 0.5, 1.02),
                (radius * 0.52, height * 0.92, 0.85, 1.12),
                (0.001, height, 1.0, 1.15),
            ]
            rings = []
            for r, h, vv, sh in prof:
                row = []
                for s in range(sides + 1):
                    ang = (s / sides) * math.tau
                    ca, sa = math.cos(ang), math.sin(ang)
                    rad_dir = v_add(v_mul(tx, ca), v_mul(tz, sa))
                    wp = v_add(pos, v_add(v_mul(rad_dir, r), v_mul(n, h)))
                    wn = v_norm(v_add(v_mul(rad_dir, 0.65), v_mul(n, 0.75)))
                    vc = (clamp(color[0] * sh, 0, 1), clamp(color[1] * sh, 0, 1), clamp(color[2] * sh, 0, 1), 1.0)
                    row.append(pb.add_vertex(wp, wn, (s / sides, vv), vc))
                rings.append(row)
            for k in range(len(rings) - 1):
                for s in range(sides):
                    # tx x tz = +n (right-handed), so outward CCW winding is (k,s)->(k,s+1)->(k+1,s+1)->(k+1,s)
                    pb.add_quad(rings[k][s], rings[k][s + 1], rings[k + 1][s + 1], rings[k + 1][s])
            return

        prof = [
            (radius * 1.08, 0.0, 0.0, 0.78),
            (radius * 0.98, height * 0.52, 0.5, 1.02),
            (radius * 0.52, height * 0.92, 0.85, 1.12),
            (0.001, height, 1.0, 1.15),
        ]
        self.add_lathe(mat, prof, segments=sides, pos=pos, rot=rot, color=color)

    # -------------------------------------------------------------------------
    # Extruded Chamfered 2D Polygon (great for pulley cheeks & curved plates)
    # -------------------------------------------------------------------------
    def add_extruded_poly(
        self,
        mat,
        poly_xy,
        thickness,
        bevel=0.015,
        pos=(0, 0, 0),
        rot=(0, 0, 0),
        uv_scale=1.5,
        color=(1.0, 1.0, 1.0),
    ):
        """
        Extrudes a CCW 2D polygon `poly_xy` along Z in [-thickness/2, +thickness/2]
        with chamfered front & back rims.
        """
        pb = self.prim(mat)
        n = len(poly_xy)
        cx = sum(p[0] for p in poly_xy) / n
        cy = sum(p[1] for p in poly_xy) / n
        hz = thickness * 0.5
        bz = min(bevel, hz * 0.45)

        def shrink(pt, amt):
            dx, dy = pt[0] - cx, pt[1] - cy
            d = math.hypot(dx, dy)
            if d < 1e-6:
                return pt
            s = max(0.1, (d - amt) / d)
            return (cx + dx * s, cy + dy * s)

        inner_poly = [shrink(p, bz * 0.85) for p in poly_xy]
        z_layers = [
            (inner_poly, -hz, (0.0, 0.0, -1.0), 0.86),
            (poly_xy, -(hz - bz), None, 0.94),
            (poly_xy, +(hz - bz), None, 1.02),
            (inner_poly, +hz, (0.0, 0.0, +1.0), 1.06),
        ]

        # Build side & bevel rings
        rings = []
        for l_poly, z, forced_n, sh in z_layers:
            row = []
            for i in range(n + 1):
                p = l_poly[i % n]
                p_prev = l_poly[(i - 1) % n]
                p_next = l_poly[(i + 1) % n]
                ex, ey = p_next[0] - p_prev[0], p_next[1] - p_prev[1]
                # Outward normal for CCW polygon is (ey, -ex)
                out = v_norm((ey, -ex, 0.0))
                ln = forced_n if forced_n is not None else out
                if forced_n is not None:
                    ln = v_norm(v_add(v_mul(out, 0.35), v_mul(forced_n, 0.9)))
                wp = xform_point((p[0], p[1], z), pos, rot)
                wn = xform_vec(ln, rot)
                vc = (clamp(color[0] * sh, 0, 1), clamp(color[1] * sh, 0, 1), clamp(color[2] * sh, 0, 1), 1.0)
                u = (i / n) * 2.0
                v = (z + hz) * uv_scale
                row.append(pb.add_vertex(wp, wn, (u, v), vc))
            rings.append(row)

        for k in range(3):
            for i in range(n):
                pb.add_quad(rings[k][i], rings[k][i + 1], rings[k + 1][i + 1], rings[k + 1][i])

        # Front (+Z) and Back (-Z) flat caps
        for is_front in (True, False):
            z = hz if is_front else -hz
            ln = (0.0, 0.0, 1.0 if is_front else -1.0)
            wn = xform_vec(ln, rot)
            sh = 1.02 if is_front else 0.88
            vc = (clamp(color[0] * sh, 0, 1), clamp(color[1] * sh, 0, 1), clamp(color[2] * sh, 0, 1), 1.0)
            c_idx = pb.add_vertex(xform_point((cx, cy, z), pos, rot), wn, (0.5, 0.5), vc)
            rim = []
            for i in range(n + 1):
                p = inner_poly[i % n]
                wp = xform_point((p[0], p[1], z), pos, rot)
                u = 0.5 + (p[0] - cx) * uv_scale
                v = 0.5 - (p[1] - cy) * uv_scale
                rim.append(pb.add_vertex(wp, wn, (u, v), vc))
            for i in range(n):
                if is_front:
                    pb.add_tri(c_idx, rim[i], rim[i + 1])
                else:
                    pb.add_tri(c_idx, rim[i + 1], rim[i])


# =============================================================================
# PROP 1: Wooden Cargo Crate (cargo_crate.glb)
# =============================================================================

def build_cargo_crate():
    m = PropMesh("Wooden Cargo Crate")
    S = 0.90          # Outer size
    frame_w = 0.115   # Chunky Sea of Thieves frame plank width
    frame_t = 0.068   # Frame depth protrusion
    panel_s = S - frame_w * 1.45
    panel_z = S * 0.5 - frame_t * 0.72

    # 1. Six recessed panel faces
    # Front (+Z) & Back (-Z): diagonal cross-brace panels (timber plank backing)
    # Left (-X) & Right (+X): dedicated distressed maritime anchor cargo stencil panels!
    # Top (+Y) & Bottom (-Y): timber planks
    m.add_panel_quad("weathered_timber", panel_s, panel_s, pos=(0, 0, panel_z), rot=(0, 0, 0), uv_rect=(0.05, 0.05, 0.95, 0.95))
    m.add_panel_quad("weathered_timber", panel_s, panel_s, pos=(0, 0, -panel_z), rot=(0, math.pi, 0), uv_rect=(0.05, 0.05, 0.95, 0.95))
    m.add_panel_quad("crate_panel", panel_s, panel_s, pos=(-panel_z, 0, 0), rot=(0, -math.pi * 0.5, 0), uv_rect=(0.03, 0.03, 0.97, 0.97), color=(0.98, 0.96, 0.93))
    m.add_panel_quad("crate_panel", panel_s, panel_s, pos=(panel_z, 0, 0), rot=(0, math.pi * 0.5, 0), uv_rect=(0.03, 0.03, 0.97, 0.97), color=(0.98, 0.96, 0.93))
    m.add_panel_quad("weathered_timber", panel_s, panel_s, pos=(0, panel_z, 0), rot=(-math.pi * 0.5, 0, 0), uv_rect=(0.05, 0.05, 0.95, 0.95), color=(1.04, 1.02, 0.98))
    m.add_panel_quad("weathered_timber", panel_s, panel_s, pos=(0, -panel_z, 0), rot=(math.pi * 0.5, 0, 0), uv_rect=(0.05, 0.05, 0.95, 0.95), color=(0.75, 0.73, 0.70))

    # 2. Chunky beveled outer frame rails along all 12 edges
    edge_off = S * 0.5 - frame_w * 0.44
    # 4 vertical corner posts (vertical lumber grain via uv_rotate=True)
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.add_beveled_box(
                "weathered_timber",
                (frame_w, S, frame_w),
                pos=(sx * edge_off, 0, sz * edge_off),
                bevel=0.018,
                uv_scale=0.95,
                uv_offset=(sx * 0.13, sz * 0.17),
                uv_rotate=True,
                ao_bottom=0.80,
                ao_top=1.06,
            )
    # 4 horizontal X rails (top/bottom, front/back)
    inner_span = S - frame_w * 1.4
    for sy in (-1, 1):
        for sz in (-1, 1):
            m.add_beveled_box(
                "weathered_timber",
                (inner_span, frame_w, frame_w),
                pos=(0, sy * edge_off, sz * edge_off),
                bevel=0.017,
                uv_scale=0.95,
                uv_offset=(0.22, sy * 0.11),
                ao_bottom=0.82 if sy < 0 else 0.94,
                ao_top=0.96 if sy < 0 else 1.08,
            )
    # 4 horizontal Z rails (top/bottom, left/right)
    for sy in (-1, 1):
        for sx in (-1, 1):
            m.add_beveled_box(
                "weathered_timber",
                (frame_w, frame_w, inner_span),
                pos=(sx * edge_off, sy * edge_off, 0),
                bevel=0.017,
                uv_scale=0.95,
                uv_offset=(sx * 0.19, 0.31),
                ao_bottom=0.82 if sy < 0 else 0.94,
                ao_top=0.96 if sy < 0 else 1.08,
            )

    # 3. Bold diagonal cross-braces on Front (+Z) and Back (-Z) recessed panels
    diag_len = (S - frame_w * 1.85) * math.sqrt(2.0)
    for sz in (-1, 1):
        m.add_beveled_box(
            "weathered_timber",
            (diag_len, 0.105, 0.044),
            pos=(0, 0, sz * (panel_z + 0.020)),
            rot=(0, 0, math.pi * 0.25 * sz),
            bevel=0.012,
            uv_scale=1.0,
            color=(1.02, 1.0, 0.97),
            ao_bottom=0.86,
            ao_top=1.06,
        )

    # 4. 8 Chunky forged wrought-iron corner brackets + 24 faceted iron rivets
    b_len = 0.175
    b_w = 0.088
    b_t = 0.022
    c_off = S * 0.5 + 0.004
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                # Corner cap + 3 wrapping straps along X, Y, Z faces
                m.add_beveled_box(
                    "wrought_iron",
                    (b_w * 1.05, b_w * 1.05, b_w * 1.05),
                    pos=(sx * (c_off - b_w * 0.48), sy * (c_off - b_w * 0.48), sz * (c_off - b_w * 0.48)),
                    bevel=0.014,
                    uv_scale=2.2,
                    color=(1.04, 1.05, 1.08),
                )
                # Strap along X face (wrapping Z/Y)
                m.add_beveled_box(
                    "wrought_iron",
                    (b_len, b_w * 0.96, b_t),
                    pos=(sx * (c_off - b_len * 0.5), sy * (c_off - b_w * 0.5), sz * (c_off - b_t * 0.35)),
                    bevel=0.006,
                    uv_scale=2.2,
                )
                # Strap along Z face
                m.add_beveled_box(
                    "wrought_iron",
                    (b_t, b_w * 0.96, b_len),
                    pos=(sx * (c_off - b_t * 0.35), sy * (c_off - b_w * 0.5), sz * (c_off - b_len * 0.5)),
                    bevel=0.006,
                    uv_scale=2.2,
                )
                # Strap along Y face (top/bottom)
                m.add_beveled_box(
                    "wrought_iron",
                    (b_len, b_t, b_w * 0.96),
                    pos=(sx * (c_off - b_len * 0.5), sy * (c_off - b_t * 0.35), sz * (c_off - b_w * 0.5)),
                    bevel=0.006,
                    uv_scale=2.2,
                )
                # 3 chunky rivets per corner bracket
                m.add_rivet("wrought_iron", (sx * (c_off - 0.125), sy * (c_off - 0.048), sz * (c_off + 0.004)), (0, 0, sz), radius=0.015, height=0.012)
                m.add_rivet("wrought_iron", (sx * (c_off + 0.004), sy * (c_off - 0.048), sz * (c_off - 0.125)), (sx, 0, 0), radius=0.015, height=0.012)
                m.add_rivet("wrought_iron", (sx * (c_off - 0.125), sy * (c_off + 0.004), sz * (c_off - 0.048)), (0, sy, 0), radius=0.015, height=0.012)

    m.ground_to_zero()
    return m


# =============================================================================
# PROP 2: Iron-Banded Oak Barrel (oak_barrel.glb)
# =============================================================================

def build_oak_barrel():
    m = PropMesh("Iron-Banded Oak Barrel")
    H = 0.96
    r_end = 0.275
    r_belly = 0.355

    def barrel_r(t):
        # Smooth stout Sea of Thieves barrel bulge (t in 0..1)
        u = (t - 0.5) * 2.0  # -1..1
        return r_end + (r_belly - r_end) * (1.0 - 0.88 * u * u - 0.12 * u * u * u * u)

    # 1. Outer Oak Staves Body + Chamfered Top/Bottom Chime Rims
    # Build profile including bottom inset, outer bulge, top beveled rim, and recessed inner wall
    profile = []
    # Bottom inner recess
    profile.append((r_end - 0.038, 0.032, 0.98, 0.65))
    profile.append((r_end - 0.034, 0.002, 0.99, 0.72))
    profile.append((r_end - 0.010, 0.0,   1.00, 0.76))

    steps = 20
    hoop_ts = (0.085, 0.315, 0.685, 0.915)
    for k in range(steps + 1):
        t = k / steps
        r = barrel_r(t)
        y = t * H
        # Subtle contact AO near each of the 4 iron hoops
        hoop_ao = 1.0
        for ht in hoop_ts:
            d = abs(t - ht)
            if d < 0.08:
                hoop_ao = min(hoop_ao, 0.80 + 0.20 * (d / 0.08))
        shade = (0.84 + 0.22 * t) * hoop_ao
        profile.append((r, y, 1.0 - t, shade))

    # Top beveled rim chime dipping down to the recessed lid
    profile.append((r_end - 0.012, H + 0.004, 0.02, 1.08))
    profile.append((r_end - 0.034, H - 0.002, 0.05, 0.96))
    profile.append((r_end - 0.036, H - 0.042, 0.09, 0.72))

    # 20 segments gives chunky subtle Sea of Thieves faceted silhouette while staying smooth
    m.add_lathe("barrel_staves", profile, segments=20, u_scale=1.0, wobble_amp=0.006, wobble_freq=6)

    # 2. Recessed Top Lid (with branded maritime anchor emblem!) & Bottom Lid
    m.add_disk("anchor_wood", r_end - 0.033, H - 0.038, segments=20, top=True, uv_scale=0.92, color=(1.02, 1.0, 0.97), shade=0.96)
    m.add_disk("weathered_timber", r_end - 0.033, 0.032, segments=20, top=False, uv_scale=0.9, color=(0.75, 0.73, 0.70), shade=0.75)

    # 3. Four Chunky Forged Cast-Iron Hoops with Conical Taper & Raised Rivets
    hoop_specs = [
        (0.085, 0.058, 0.018),
        (0.315, 0.064, 0.018),
        (0.685, 0.064, 0.018),
        (0.915, 0.058, 0.018),
    ]
    for ht, hh, thick in hoop_specs:
        t0 = clamp(ht - hh * 0.5 / H, 0.02, 0.98)
        t1 = clamp(ht + hh * 0.5 / H, 0.02, 0.98)
        r0 = barrel_r(t0)
        r1 = barrel_r(t1)
        y0, y1 = t0 * H, t1 * H
        bev = 0.007
        h_prof = [
            (r0 - 0.004, y0, 0.0, 0.72),
            (r0 + thick - bev * 0.5, y0, 0.15, 0.84),
            (r0 + thick, y0 + bev, 0.28, 0.96),
            (r1 + thick, y1 - bev, 0.72, 1.08),
            (r1 + thick - bev * 0.5, y1, 0.85, 1.12),
            (r1 - 0.004, y1, 1.0, 0.78),
        ]
        m.add_lathe("wrought_iron", h_prof, segments=20, u_scale=3.0, color=(1.02, 1.04, 1.08))

        # 10 chunky rivets evenly spaced around each hoop
        rm = (r0 + r1) * 0.5 + thick - 0.002
        ym = (y0 + y1) * 0.5
        n_riv = 10
        for i in range(n_riv):
            ang = (i + 0.5) * math.tau / n_riv
            ca, sa = math.cos(ang), math.sin(ang)
            m.add_rivet(
                "wrought_iron",
                (rm * ca, ym, rm * sa),
                (ca, 0.0, sa),
                radius=0.013,
                height=0.011,
                sides=6,
            )

    # 4. Chunky oak bung stopper on side belly
    m.add_rivet("weathered_timber", (r_belly - 0.002, H * 0.50, 0.0), (1.0, 0.0, 0.0), radius=0.028, height=0.018, sides=8, color=(0.88, 0.80, 0.72))

    m.ground_to_zero()
    return m


# =============================================================================
# PROP 3: Cast-Iron Mooring Bollard with Coiled Hemp Rope (mooring_bollard.glb)
# =============================================================================

def build_mooring_bollard():
    m = PropMesh("Cast-Iron Mooring Bollard & Rope")

    # 1. Chunky 4-Plank Weathered Timber Dock Mounting Block
    plank_len = 0.92
    plank_w = 0.215
    plank_h = 0.125
    gap = 0.016
    offsets_y = (0.0, 0.006, -0.004, 0.003)
    offsets_l = (0.0, 0.03, -0.02, 0.015)
    for i in range(4):
        z_pos = (i - 1.5) * (plank_w + gap)
        m.add_beveled_box(
            "weathered_timber",
            (plank_len + offsets_l[i], plank_h, plank_w),
            pos=(offsets_l[i] * 0.3, plank_h * 0.5 + offsets_y[i], z_pos),
            bevel=0.020,
            uv_scale=1.05,
            uv_offset=(i * 0.17, i * 0.23),
            ao_bottom=0.76,
            ao_top=1.05,
        )

    deck_y = plank_h + 0.004

    # 2. Bolted Square Cast-Iron Base Plate
    plate_s = 0.56
    plate_h = 0.062
    m.add_beveled_box(
        "wrought_iron",
        (plate_s, plate_h, plate_s),
        pos=(0, deck_y + plate_h * 0.5, 0),
        bevel=0.018,
        uv_scale=1.6,
        ao_bottom=0.78,
        ao_top=1.08,
        taper_x=-0.08,
        taper_z=-0.08,
    )
    # 4 Chunky Hex Anchor Bolts with Washers at Plate Corners
    bolt_off = 0.205
    for sx in (-1, 1):
        for sz in (-1, 1):
            bx, bz = sx * bolt_off, sz * bolt_off
            # Washer ring
            m.add_lathe(
                "wrought_iron",
                [(0.042, 0.0, 0.0, 0.8), (0.042, 0.012, 0.5, 1.0), (0.022, 0.012, 1.0, 1.0)],
                segments=10,
                pos=(bx, deck_y + plate_h - 0.004, bz),
            )
            # Chunky hex bolt head
            m.add_rivet("wrought_iron", (bx, deck_y + plate_h + 0.006, bz), (0, 1, 0), radius=0.028, height=0.028, sides=6, color=(1.04, 1.07, 1.12))

    # 3. Heavy Mushroom-Capped Cast-Iron Bollard Body
    base_y = deck_y + plate_h - 0.005
    bollard_profile = [
        (0.215, 0.000, 1.00, 0.72),
        (0.210, 0.028, 0.94, 0.86),
        (0.168, 0.055, 0.88, 0.80),
        (0.142, 0.105, 0.78, 0.82),
        (0.136, 0.255, 0.50, 0.88),
        (0.145, 0.325, 0.36, 0.90),
        (0.195, 0.355, 0.28, 0.85),  # Under-cap lip overhang shadow
        (0.228, 0.388, 0.20, 1.00),
        (0.232, 0.432, 0.12, 1.08),
        (0.212, 0.465, 0.06, 1.14),
        (0.150, 0.486, 0.03, 1.16),
        (0.065, 0.496, 0.01, 1.16),
        (0.002, 0.499, 0.00, 1.15),
    ]
    m.add_lathe("wrought_iron", bollard_profile, segments=22, pos=(0, base_y, 0), u_scale=2.2, wobble_amp=0.012, wobble_freq=5)

    # 4. Chunky Coiled Braided Hemp Mooring Rope (4 tight wraps + trailing dock tail)
    rope_r = 0.033
    wrap_r = 0.168
    pts = []
    rads = []
    turns = 3.75
    n_helix = 112
    y_start = base_y + 0.295
    y_end = base_y + 0.072

    # Start tucked subtly under top turn
    for i in range(n_helix):
        t = i / (n_helix - 1)
        ang = t * turns * math.tau + 0.4
        # Slight chunky organic overlap variation
        r_cur = wrap_r + 0.007 * math.sin(ang * 2.0) + (0.018 if t > 0.85 else 0.0) * ((t - 0.85) / 0.15)
        y_cur = y_start + (y_end - y_start) * t + 0.005 * math.cos(ang * 3.0)
        pts.append((r_cur * math.cos(ang), y_cur, r_cur * math.sin(ang)))
        rads.append(rope_r * (0.92 if i < 4 else 1.0))

    # Trailing mooring rope draping smoothly off the bollard, over the iron base plate & timber planks
    last_p = pts[-1]
    tail_ctrl = [
        last_p,
        (0.24, base_y + 0.040, 0.12),
        (0.32, deck_y + 0.038, 0.22),
        (0.41, deck_y + 0.034, 0.30),
        (0.49, deck_y - 0.025, 0.36),
        (0.55, 0.038, 0.41),
        (0.64, 0.032, 0.46),
        (0.73, 0.029, 0.44),
    ]
    # Catmull-Rom / cubic smoothing along tail control points
    for seg in range(len(tail_ctrl) - 1):
        p0 = tail_ctrl[max(0, seg - 1)]
        p1 = tail_ctrl[seg]
        p2 = tail_ctrl[seg + 1]
        p3 = tail_ctrl[min(len(tail_ctrl) - 1, seg + 2)]
        sub = 5
        for k in range(1, sub + 1):
            u = k / sub
            u2 = u * u
            u3 = u2 * u
            px = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * u + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * u3)
            py = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * u + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3)
            pz = 0.5 * ((2 * p1[2]) + (-p0[2] + p2[2]) * u + (2 * p0[2] - 5 * p1[2] + 4 * p2[2] - p3[2]) * u2 + (-p0[2] + 3 * p1[2] - 3 * p2[2] + p3[2]) * u3)
            pts.append((px, max(0.024, py), pz))
            # Slightly flare/fray then taper at very tip
            is_end = (seg == len(tail_ctrl) - 2)
            rads.append(rope_r * (1.0 - 0.35 * u if is_end else 1.0))

    m.add_tube(
        "hemp_rope",
        pts,
        rads,
        radial_segments=10,
        u_scale=1.0,
        v_scale=4.5,
        color=(1.04, 1.01, 0.96),
    )

    m.ground_to_zero()
    return m


# =============================================================================
# PROP 4: Brass & Wrought-Iron Dock Oil Lantern (oil_lantern.glb)
# =============================================================================

def build_oil_lantern():
    m = PropMesh("Brass & Wrought-Iron Oil Lantern")

    # 1. Flared Tarnished Brass Oil Reservoir Base (Y = 0.0 to 0.115)
    base_prof = [
        (0.112, 0.000, 1.00, 0.78),
        (0.118, 0.012, 0.94, 0.96),
        (0.114, 0.024, 0.88, 1.04),
        (0.104, 0.032, 0.82, 0.90),
        (0.098, 0.068, 0.56, 1.00),
        (0.088, 0.086, 0.42, 0.94),
        (0.095, 0.096, 0.32, 1.08),
        (0.082, 0.108, 0.18, 0.96),
        (0.066, 0.115, 0.05, 0.88),
    ]
    m.add_lathe("aged_brass", base_prof, segments=22, u_scale=2.0, cap_bottom=True, cap_top=True)

    # Inner brass candle/wick holder cup + glowing candle & flame inside globe!
    burner_prof = [
        (0.032, 0.112, 0.9, 0.9),
        (0.036, 0.138, 0.5, 1.05),
        (0.026, 0.146, 0.1, 1.0),
    ]
    m.add_lathe("aged_brass", burner_prof, segments=14, cap_top=True)

    # Glowing teardrop flame inside globe (Y = 0.148 to 0.215)
    flame_prof = [
        (0.006, 0.148, 0.9, 1.0),
        (0.022, 0.166, 0.65, 1.1),
        (0.025, 0.182, 0.50, 1.2),
        (0.015, 0.200, 0.28, 1.15),
        (0.002, 0.218, 0.05, 1.1),
    ]
    m.add_lathe("lantern_flame", flame_prof, segments=12, color=(1.0, 0.96, 0.78))

    # 2. Glowing Rippled Amber Glass Globe (Y = 0.112 to 0.278)
    globe_prof = []
    n_g = 12
    for k in range(n_g + 1):
        t = k / n_g
        y = 0.112 + t * 0.166
        # Classic pear/barrel storm lantern globe bulge
        bulge = math.sin(t * math.pi)
        r = 0.066 + 0.028 * (bulge ** 0.78)
        globe_prof.append((r, y, 1.0 - t, 1.0))
    m.add_lathe("lantern_glass", globe_prof, segments=20, u_scale=1.0)

    # 3. Domed Tarnished Brass Cap & Vented Chimney (Y = 0.274 to 0.425)
    cap_prof = [
        (0.072, 0.274, 1.00, 0.78),
        (0.118, 0.286, 0.88, 0.92),  # Wide rain brim
        (0.122, 0.296, 0.80, 1.08),
        (0.114, 0.304, 0.72, 1.12),
        (0.092, 0.326, 0.56, 1.06),
        (0.064, 0.346, 0.42, 0.96),
        (0.056, 0.354, 0.36, 0.84),  # Chimney waist
        (0.058, 0.382, 0.24, 0.98),
        (0.066, 0.390, 0.18, 1.08),  # Chimney flange
        (0.050, 0.408, 0.10, 1.10),  # Top dome
        (0.022, 0.420, 0.04, 1.14),
        (0.014, 0.432, 0.02, 1.12),  # Finial knob
        (0.002, 0.438, 0.00, 1.12),
    ]
    m.add_lathe("aged_brass", cap_prof, segments=22, u_scale=2.0)

    # Dark vent holes / decorative wrought-iron rivets around chimney collar
    for i in range(8):
        ang = i * math.tau / 8
        m.add_rivet("wrought_iron", (0.057 * math.cos(ang), 0.368, 0.057 * math.sin(ang)), (math.cos(ang), 0, math.sin(ang)), radius=0.009, height=0.007, sides=6)

    # 4. Wrought-Iron Protective Cage (rings + 4 curved vertical guard bars)
    def add_ring(radius, y, tube_r=0.009):
        pts = [(radius * math.cos(i * math.tau / 24), y, radius * math.sin(i * math.tau / 24)) for i in range(24)]
        m.add_tube("wrought_iron", pts, tube_r, radial_segments=8, closed=True, v_scale=5.0)

    add_ring(0.103, 0.102, 0.0095)  # Lower collar ring
    add_ring(0.108, 0.195, 0.0085)  # Mid guard ring
    add_ring(0.118, 0.284, 0.0095)  # Upper brim collar ring

    # 4 curved chunky vertical cage guard bars
    for i in range(4):
        ang = i * math.tau / 4 + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        bar_pts = []
        for k in range(11):
            t = k / 10
            y = 0.095 + t * 0.195
            bulge = math.sin(t * math.pi)
            r = 0.098 + 0.015 * bulge + 0.012 * t
            bar_pts.append((r * ca, y, r * sa))
        m.add_tube("wrought_iron", bar_pts, 0.0095, radial_segments=8, v_scale=6.0)

    # 5. Side Pivot Lugs & Signature Wavy Wrought-Iron Bail Handle
    for sx in (-1, 1):
        m.add_rivet("wrought_iron", (sx * 0.088, 0.335, 0.0), (sx, 0.2, 0), radius=0.018, height=0.018, sides=8)

    bail_pts = []
    n_b = 28
    for k in range(n_b + 1):
        t = k / n_b
        ang = math.pi * (1.0 - t)  # left (pi) over top (pi/2) to right (0)
        # Signature chunky Victorian wavy dip at top center + flared shoulders (matching concept art!)
        r_x = 0.098 + 0.012 * math.sin(t * math.pi * 2.0) ** 2
        x = r_x * math.cos(ang)
        arch = math.sin(ang)
        wave = 0.014 * math.cos((t - 0.5) * math.tau * 1.5) * (arch ** 1.5)
        y = 0.338 + 0.165 * (arch ** 0.72) + wave
        bail_pts.append((x, y, 0.0))
    m.add_tube("wrought_iron", bail_pts, 0.0115, radial_segments=8, v_scale=6.0)

    m.ground_to_zero()
    return m


# =============================================================================
# PROP 5: Wooden Two-Wheeled Hand Truck / Sack Barrow (sack_barrow.glb)
# =============================================================================

def build_sack_barrow():
    m = PropMesh("Wooden Dock Sack Barrow")

    # Build in local frame where rail runs up along +Y, then tilt back ~22 deg into
    # natural stable resting pose standing on the two wheels and front iron toe plate!
    rail_len = 1.24
    half_w_bot = 0.215
    half_w_top = 0.250

    # Beveled rectangular cross section for chunky oak rails
    rect_cs = [
        (-0.85, -1.0), (0.85, -1.0), (1.0, -0.78),
        (1.0, 0.78), (0.85, 1.0), (-0.85, 1.0),
        (-1.0, 0.78), (-1.0, -0.78),
    ]

    def rail_pos(side, t):
        """side = -1 or +1, t in 0 (toe) .. 1 (handle grip)."""
        x = side * (half_w_bot + (half_w_top - half_w_bot) * (t ** 1.15))
        # Subtle graceful flare outward at very top grips
        if t > 0.78:
            g = (t - 0.78) / 0.22
            x += side * 0.025 * g * g
        y = t * rail_len
        # Curve handle gently backward (-Z) at top 28%
        z = 0.0
        if t > 0.72:
            g = (t - 0.72) / 0.28
            z = -0.115 * (g ** 1.85)
        return (x, y, z)

    # 1. Two Chunky Curved Oak Side Rails / Handles (longitudinal single-plank wood grain!)
    for side in (-1, 1):
        pts = [rail_pos(side, k / 20) for k in range(21)]
        rads = [0.036 if k < 16 else (0.036 - 0.008 * ((k - 16) / 4)) for k in range(21)]
        m.add_tube(
            "weathered_timber",
            pts,
            rads,
            cross_section=rect_cs,
            u_scale=1.0,
            v_scale=0.85,
            swap_uv=True,
            v_band=(0.24, 0.37) if side < 0 else (0.44, 0.57),
            color=(1.02, 1.0, 0.96),
        )

    # 2. Four Arched Beveled Wooden Cross-Slats (longitudinal grain along each slat!)
    slat_bands = [(0.05, 0.16), (0.24, 0.36), (0.64, 0.76), (0.83, 0.95)]
    for s_idx, st in enumerate((0.14, 0.34, 0.54, 0.73)):
        pL = rail_pos(-1, st)
        pR = rail_pos(+1, st)
        slat_pts = []
        n_s = 9
        for k in range(n_s):
            u = k / (n_s - 1)
            x = pL[0] + (pR[0] - pL[0]) * u
            y = pL[1] + 0.012 * math.sin(u * math.pi)
            z = pL[2] - 0.026 * math.sin(u * math.pi) + 0.012
            slat_pts.append((x, y, z))
        slat_cs = [(-0.45, -1.0), (0.45, -1.0), (0.55, -0.7), (0.55, 0.7), (0.45, 1.0), (-0.45, 1.0), (-0.55, 0.7), (-0.55, -0.7)]
        m.add_tube(
            "weathered_timber",
            slat_pts,
            0.044,
            cross_section=slat_cs,
            u_scale=1.0,
            v_scale=1.05,
            swap_uv=True,
            v_band=slat_bands[s_idx],
            color=(0.98, 0.96, 0.93),
        )
        # Iron carriage bolt heads fastening each slat to rails
        for side in (-1, 1):
            p = rail_pos(side, st)
            m.add_rivet("wrought_iron", (p[0], p[1], p[2] + 0.032), (0, 0, 1), radius=0.012, height=0.009, sides=6)

    # 3. Forged Wrought-Iron Curved Toe Plate & Side Straps
    # Bottom U-frame shovel blade projecting forward (+Z) from rail bottoms
    blade_w = half_w_bot * 2.0 + 0.06
    blade_d = 0.29
    # Main forged toe lip bar across front + two side arms curving up into rail cheeks
    toe_loop = [
        (-half_w_bot - 0.012, 0.24, 0.026),
        (-half_w_bot - 0.012, 0.03, 0.034),
        (-half_w_bot - 0.010, 0.005, 0.095),
        (-half_w_bot * 0.92, -0.004, blade_d),
        (0.0, -0.006, blade_d + 0.012),
        (half_w_bot * 0.92, -0.004, blade_d),
        (half_w_bot + 0.010, 0.005, 0.095),
        (half_w_bot + 0.012, 0.03, 0.034),
        (half_w_bot + 0.012, 0.24, 0.026),
    ]
    flat_bar_cs = [(-0.42, -1.0), (0.42, -1.0), (0.42, 1.0), (-0.42, 1.0)]
    m.add_tube("wrought_iron", toe_loop, 0.024, cross_section=flat_bar_cs, u_scale=0.6, v_scale=3.0)

    # Solid beveled iron shovel plate floor across toe
    m.add_beveled_box(
        "wrought_iron",
        (blade_w * 0.92, 0.018, blade_d * 0.72),
        pos=(0, 0.002, blade_d * 0.42),
        bevel=0.006,
        uv_scale=2.0,
    )
    # Iron side mounting brackets & rivets clamping toe plate to oak rails
    for side in (-1, 1):
        m.add_beveled_box(
            "wrought_iron",
            (0.088, 0.24, 0.086),
            pos=(side * half_w_bot, 0.11, 0.004),
            bevel=0.010,
            uv_scale=2.2,
        )
        m.add_rivet("wrought_iron", (side * (half_w_bot + 0.044), 0.18, 0.008), (side, 0, 0), radius=0.013, height=0.010)
        m.add_rivet("wrought_iron", (side * (half_w_bot + 0.044), 0.06, 0.008), (side, 0, 0), radius=0.013, height=0.010)

    # 4. Rear Axle Brackets, Iron Axle & Two Chunky Spoked Wooden Wheels with Iron Rims
    axle_y = 0.115
    axle_z = -0.145
    wheel_r = 0.175
    wheel_x = half_w_bot + 0.088

    # Axle struts from rails to axle
    for side in (-1, 1):
        strut_pts = [
            (side * half_w_bot, 0.26, -0.02),
            (side * half_w_bot, axle_y, axle_z),
            (side * half_w_bot, 0.04, -0.02),
        ]
        m.add_tube("wrought_iron", strut_pts, 0.018, radial_segments=8, v_scale=4.0)

    # Stout iron axle bar
    m.add_tube(
        "wrought_iron",
        [(-(wheel_x + 0.055), axle_y, axle_z), (wheel_x + 0.055, axle_y, axle_z)],
        0.020,
        radial_segments=10,
        v_scale=3.0,
    )

    # Two Chunky Spoked Wooden Wheels
    for side in (-1, 1):
        wx = side * wheel_x
        # Build wheel aligned along X axis (rotate Y-axis lathe by +90 deg around Z)
        w_rot = (0.0, 0.0, -math.pi * 0.5)
        w_pos = (wx, axle_y, axle_z)

        # Outer Forged Iron Tire Band
        tire_w = 0.056
        tire_prof = [
            (wheel_r - 0.016, -tire_w * 0.5, 0.0, 0.80),
            (wheel_r, -tire_w * 0.42, 0.2, 0.96),
            (wheel_r + 0.004, 0.0, 0.5, 1.08),
            (wheel_r, tire_w * 0.42, 0.8, 1.02),
            (wheel_r - 0.016, tire_w * 0.5, 1.0, 0.82),
        ]
        m.add_lathe("wrought_iron", tire_prof, segments=20, pos=w_pos, rot=w_rot, u_scale=2.5)

        # Inner Wooden Felloe Rim (beveled ring inside tire)
        felloe_w = 0.048
        felloe_r_out = wheel_r - 0.013
        felloe_r_in = wheel_r - 0.046
        # Outer wood face -> side -> inner face -> other side
        felloe_prof = [
            (felloe_r_out, -felloe_w * 0.5, 0.0, 0.85),
            (felloe_r_in, -felloe_w * 0.46, 0.25, 0.88),
            (felloe_r_in, felloe_w * 0.46, 0.75, 0.96),
            (felloe_r_out, felloe_w * 0.5, 1.0, 0.92),
        ]
        m.add_lathe("weathered_timber", felloe_prof, segments=20, pos=w_pos, rot=w_rot, u_scale=2.0)

        # Wooden Wheel Hub + Iron Axle Cap
        hub_prof = [
            (0.052, -0.044, 0.0, 0.82),
            (0.056, -0.025, 0.25, 0.96),
            (0.056, 0.025, 0.75, 1.02),
            (0.052, 0.044, 1.0, 0.88),
        ]
        m.add_lathe("weathered_timber", hub_prof, segments=14, pos=w_pos, rot=w_rot, cap_bottom=True, cap_top=True)
        # Iron hub bands & end nut
        m.add_rivet("wrought_iron", (wx + side * 0.044, axle_y, axle_z), (side, 0, 0), radius=0.032, height=0.022, sides=6)

        # 8 Chunky Wooden Spokes (longitudinal single-plank wood grain)
        for sp in range(8):
            ang = sp * math.tau / 8
            dy = math.cos(ang)
            dz = math.sin(ang)
            p0 = (wx, axle_y + dy * 0.042, axle_z + dz * 0.042)
            p1 = (wx, axle_y + dy * (felloe_r_in + 0.008), axle_z + dz * (felloe_r_in + 0.008))
            m.add_tube("weathered_timber", [p0, p1], [0.016, 0.013], radial_segments=8, v_scale=1.2, swap_uv=True, v_band=(0.26, 0.35))

    # Tilt the sack barrow by -0.155 rad (~9 deg) so BOTH the two iron-rimmed wheels AND the
    # front iron toe-plate lip sit solidly grounded on Y = 0, matching the concept art!
    m.transform_all(rot=(-0.155, 0.0, 0.0))
    m.ground_to_zero()
    return m


# =============================================================================
# PROP 6: Timber Pulley Block & Iron Cargo Hook (pulley_hook.glb)
# =============================================================================

def build_pulley_hook():
    m = PropMesh("Timber Pulley Block & Cargo Hook")

    # Center of sheave wheel at Y = 0.44
    cy = 0.44
    rx_oval = 0.145
    ry_oval = 0.205

    # Generate chunky rounded oval polygon for the two wooden side cheeks
    oval_poly = []
    n_ov = 20
    for i in range(n_ov):
        ang = (i / n_ov) * math.tau
        # Slightly fuller at top/bottom like a traditional 1850s wooden ship's rigging block
        px = rx_oval * math.cos(ang)
        py = ry_oval * math.sin(ang)
        oval_poly.append((px, py))

    # 1. Two Chunky Chamfered Oak Cheek Plates (Left & Right in Z)
    cheek_t = 0.056
    slot_half = 0.044  # space for grooved sheave wheel
    for sz in (-1, 1):
        m.add_extruded_poly(
            "weathered_timber",
            oval_poly,
            thickness=cheek_t,
            bevel=0.016,
            pos=(0, cy, sz * (slot_half + cheek_t * 0.5)),
            uv_scale=2.2,
            color=(1.02, 1.0, 0.96),
        )
    # Bottom internal oak spacer block joining the two cheeks below the sheave
    m.add_beveled_box(
        "weathered_timber",
        (0.145, 0.075, slot_half * 2.0 + 0.01),
        pos=(0, cy - 0.145, 0),
        bevel=0.012,
        uv_scale=1.8,
        color=(0.86, 0.84, 0.80),
    )

    # 2. Recessed Grooved Wooden Sheave Wheel (rotating around Z axis!)
    sh_r = 0.125
    sh_w = 0.072
    sheave_prof = [
        (0.032, -sh_w * 0.5, 0.0, 0.78),
        (sh_r, -sh_w * 0.48, 0.18, 0.94),
        (sh_r, -sh_w * 0.30, 0.30, 0.98),
        (sh_r - 0.026, 0.0, 0.50, 0.72),   # Deep rope groove in center
        (sh_r, sh_w * 0.30, 0.70, 0.98),
        (sh_r, sh_w * 0.48, 0.82, 0.94),
        (0.032, sh_w * 0.5, 1.0, 0.78),
    ]
    # Rotate Y-axis lathe onto Z-axis via rot_x(pi/2)
    m.add_lathe("weathered_timber", sheave_prof, segments=22, pos=(0, cy, 0), rot=(math.pi * 0.5, 0, 0), u_scale=2.0)

    # 3. Forged Wrought-Iron Strapping Band Wrapping Vertically Around Both Cheeks
    strap_w = 0.076
    strap_t = 0.022
    z_out = slot_half + cheek_t + strap_t * 0.35
    # Left & right vertical iron cheek straps
    for sz in (-1, 1):
        m.add_beveled_box(
            "wrought_iron",
            (strap_w, ry_oval * 2.02, strap_t),
            pos=(0, cy, sz * z_out),
            bevel=0.007,
            uv_scale=2.4,
            ao_bottom=0.84,
            ao_top=1.08,
        )
        # Top & bottom rivets on iron cheek strap
        for ry_off in (-0.145, 0.145):
            m.add_rivet("wrought_iron", (0, cy + ry_off, sz * (z_out + strap_t * 0.45)), (0, 0, sz), radius=0.015, height=0.011, sides=6)

    # Top forged iron arch collar bridging over the top of the block
    top_arch = [
        (0, cy + ry_oval - 0.02, -z_out),
        (0, cy + ry_oval + 0.055, -z_out * 0.65),
        (0, cy + ry_oval + 0.082, 0.0),
        (0, cy + ry_oval + 0.055, z_out * 0.65),
        (0, cy + ry_oval - 0.02, z_out),
    ]
    m.add_tube("wrought_iron", top_arch, 0.028, radial_segments=8, v_scale=4.0)

    # Bottom forged iron yoke bridging below block to hook shackle
    bot_arch = [
        (0, cy - ry_oval + 0.02, -z_out),
        (0, cy - ry_oval - 0.032, -z_out * 0.60),
        (0, cy - ry_oval - 0.048, 0.0),
        (0, cy - ry_oval - 0.032, z_out * 0.60),
        (0, cy - ry_oval + 0.02, z_out),
    ]
    m.add_tube("wrought_iron", bot_arch, 0.026, radial_segments=8, v_scale=4.0)

    # 4. Tarnished Brass Axle Pin & Prominent Domed Boss Caps Protruding Clearly Outside Iron Straps!
    for sz in (-1, 1):
        # Brass collar ring + domed pin boss clearly proud of the wrought-iron cheek strap
        m.add_rivet(
            "aged_brass",
            (0, cy, sz * (z_out + strap_t * 0.48)),
            (0, 0, sz),
            radius=0.036,
            height=0.032,
            sides=12,
            color=(1.15, 1.08, 0.92),
        )

    # 5. Heavy Chunky Forged Iron Cargo Hook Suspended Below Block (Y = 0.02 to 0.21)
    # Swivel eye ring at bottom of yoke
    swivel_y = cy - ry_oval - 0.072
    m.add_lathe(
        "wrought_iron",
        [(0.026, -0.022, 0.0, 0.82), (0.032, 0.0, 0.5, 1.04), (0.026, 0.022, 1.0, 0.92)],
        segments=12,
        pos=(0, swivel_y + 0.015, 0),
        cap_bottom=True,
        cap_top=True,
    )
    # Sculpted tapered J-curve cargo hook (chunky belly, tapered upturned point)
    hook_ctrl = [
        (0.000, swivel_y + 0.005, 0.0, 0.022),
        (0.000, swivel_y - 0.028, 0.0, 0.024),
        (-0.028, swivel_y - 0.056, 0.0, 0.026),
        (-0.062, swivel_y - 0.095, 0.0, 0.029),
        (-0.052, swivel_y - 0.145, 0.0, 0.033),  # Chunky heavy bottom belly of hook
        (0.005, swivel_y - 0.162, 0.0, 0.032),
        (0.062, swivel_y - 0.140, 0.0, 0.026),
        (0.082, swivel_y - 0.092, 0.0, 0.020),
        (0.068, swivel_y - 0.056, 0.0, 0.012),   # Tapered upturned hook tip
        (0.052, swivel_y - 0.044, 0.0, 0.006),
    ]
    h_pts = [(c[0], c[1], c[2]) for c in hook_ctrl]
    h_rads = [c[3] for c in hook_ctrl]
    m.add_tube("wrought_iron", h_pts, h_rads, radial_segments=10, v_scale=4.5)

    # 6. Braided Hemp Hoist Rope Threaded Over the Wooden Sheave & Rising Upward
    rope_r = 0.024
    sheave_track_r = sh_r - 0.004
    rope_pts = []
    # Left taut hoisting strand coming down from Y = 0.88 into sheave left side
    for k in range(8):
        t = k / 7
        y = 0.88 * (1.0 - t) + cy * t
        rope_pts.append((-sheave_track_r - 0.004 * (1.0 - t), y, 0.0))
    # Wrap smoothly over the bottom/top of the sheave? In concept art the two ropes rise
    # UP from the left & right sides around the LOWER half of the sheave inside the pulley!
    # Let's wrap around the lower semicircle (-pi -> 0) inside the grooved wheel, matching concept art!
    for k in range(1, 16):
        ang = math.pi + (k / 16) * math.pi  # pi -> 2*pi (bottom semicircle)
        rope_pts.append((sheave_track_r * math.cos(ang), cy + sheave_track_r * math.sin(ang), 0.0))
    # Right taut hoisting strand rising back up to Y = 0.88
    for k in range(8):
        t = k / 7
        y = cy * (1.0 - t) + 0.88 * t
        rope_pts.append((sheave_track_r + 0.004 * t, y, 0.0))

    m.add_tube("hemp_rope", rope_pts, rope_r, radial_segments=10, u_scale=1.0, v_scale=5.0, color=(1.04, 1.01, 0.96))

    m.ground_to_zero()
    return m


# =============================================================================
# PROP 7: Stacked Burlap Grain Sacks (grain_sacks.glb)
# =============================================================================

def _add_single_grain_sack(m, pos, rot, scale=(1.0, 1.0, 1.0), slump_x=0.04, standing=True):
    """Sculpts one plump, sagging, hand-tied burlap grain sack with cinched hemp twine."""
    pb = m.prim("burlap_sack")
    sx, sy, sz = scale
    rings_n = 16
    segs = 20

    # Vertical profile from flat sagging base -> plump belly -> cinched neck -> ruffled top ear
    prof = [
        (0.002, 0.000, 0.00, 0.70),
        (0.165, 0.006, 0.06, 0.76),
        (0.245, 0.045, 0.14, 0.84),
        (0.285, 0.125, 0.24, 0.92),
        (0.292, 0.235, 0.36, 0.98),
        (0.268, 0.365, 0.49, 1.02),
        (0.215, 0.490, 0.62, 1.04),
        (0.135, 0.585, 0.72, 0.96),
        (0.072, 0.635, 0.79, 0.76),  # Cinched rope neck!
        (0.095, 0.675, 0.86, 0.98),  # Flared gathered burlap ruffle
        (0.132, 0.735, 0.94, 1.08),
        (0.075, 0.755, 0.98, 0.92),
        (0.002, 0.715, 1.00, 0.74),  # Tucked center inside ruffle
    ]

    ring_pts = []
    for k, (r, y, v_uv, sh) in enumerate(prof):
        row = []
        t = y / 0.755
        # Organic sack squish (slightly oval + gentle side slump + cloth crease ripples at neck/ruffle)
        for s in range(segs + 1):
            ang = (s / segs) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            ruffle = 1.0 + (0.14 * math.sin(ang * 5.0 + 0.6) if k >= 9 else 0.0)
            crease = 1.0 + (0.045 * math.cos(ang * 3.0 + t * 4.0) if 2 <= k <= 7 else 0.0)
            rx = r * 1.12 * ruffle * crease * sx
            rz = r * 0.88 * ruffle * crease * sz
            lx = rx * ca + slump_x * (t * t) * sx
            ly = y * sy
            lz = rz * sa
            wp = xform_point((lx, ly, lz), pos, rot)
            row.append((wp, (s / segs * 1.6, v_uv * 1.35), sh))
        ring_pts.append(row)

    # Compute smooth outward normals via finite differences on ring_pts
    n_k = len(ring_pts)
    grid_idx = []
    for k in range(n_k):
        k0 = max(0, k - 1)
        k1 = min(n_k - 1, k + 1)
        row_i = []
        for s in range(segs + 1):
            sm = (s - 1) % segs
            sp = (s + 1) % segs
            p_cur, uv, sh = ring_pts[k][s]
            du = v_sub(ring_pts[k][sp][0], ring_pts[k][sm][0])
            dv = v_sub(ring_pts[k1][s][0], ring_pts[k0][s][0])
            # Recall (+X -> +Z) with +Y up: du x dv points INWARD, so dv x du points OUTWARD!
            wn = v_norm(v_cross(dv, du))
            if k == 0:
                wn = xform_vec((0, -1, 0), rot)
            elif k == n_k - 1:
                wn = xform_vec((0, 1, 0), rot)
            vc = (clamp(sh, 0, 1), clamp(sh * 0.98, 0, 1), clamp(sh * 0.94, 0, 1), 1.0)
            row_i.append(pb.add_vertex(p_cur, wn, uv, vc))
        grid_idx.append(row_i)

    for k in range(n_k - 1):
        for s in range(segs):
            pb.add_quad(grid_idx[k][s], grid_idx[k + 1][s], grid_idx[k + 1][s + 1], grid_idx[k][s + 1])

    # Double loop of cinched hemp twine around neck (y = 0.635 * sy)
    if standing:
        neck_y = 0.635 * sy
        neck_x = slump_x * ((0.635 / 0.755) ** 2) * sx
        for dy_off in (-0.014, 0.012):
            pts = []
            for s in range(18):
                ang = (s / 18) * math.tau
                lp = (neck_x + 0.088 * sx * math.cos(ang), neck_y + dy_off * sy, 0.074 * sz * math.sin(ang))
                pts.append(xform_point(lp, pos, rot))
            m.add_tube("hemp_rope", pts, 0.015 * sx, radial_segments=7, closed=True, v_scale=6.0)


def build_grain_sacks():
    m = PropMesh("Stacked Burlap Grain Sacks")

    # 1. Tall plump hero sack standing back-left
    _add_single_grain_sack(m, pos=(-0.19, 0.0, -0.09), rot=(0.04, 0.35, -0.06), scale=(1.05, 1.08, 1.02), slump_x=0.05)

    # 2. Companion upright sack leaning warmly against Sack 1 on the right
    _add_single_grain_sack(m, pos=(0.24, 0.0, -0.04), rot=(-0.05, -0.45, 0.16), scale=(0.98, 0.96, 0.96), slump_x=-0.04)

    # 3. Heavy horizontal grain sack lying slumped across the front of the pair
    _add_single_grain_sack(
        m,
        pos=(-0.34, 0.21, 0.28),
        rot=(0.12, 0.26, -1.48),
        scale=(0.90, 0.98, 0.86),
        slump_x=0.03,
        standing=True,
    )

    m.ground_to_zero()
    return m


# =============================================================================
# PROP 8: Dockside Timber Jib Crane & Winch (jib_crane.glb)
# =============================================================================

def build_jib_crane():
    m = PropMesh("Dockside Timber Jib Crane")

    # Centered with crane king-post at (0, 0, 0) and jib arm extending toward -X
    # so the hanging hook eye sits at (-0.83, 1.76, 0.0) right over the pulley block!
    post_h = 2.18
    post_w = 0.24

    # 1. Heavy Bolted Cast-Iron Base Collar Plate on Pier
    m.add_beveled_box("wrought_iron", (0.50, 0.065, 0.50), pos=(0, 0.032, 0), bevel=0.016, uv_scale=1.8, taper_x=-0.10, taper_z=-0.10)
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.add_rivet("wrought_iron", (sx * 0.175, 0.064, sz * 0.175), (0, 1, 0), radius=0.024, height=0.024, sides=6)

    # 2. Chunky Chamfered Creosote-Timber Vertical King-Post (vertical grain!)
    m.add_beveled_box(
        "crane_timber",
        (post_w, post_h, post_w),
        pos=(0, post_h * 0.5 + 0.04, 0),
        bevel=0.024,
        uv_scale=0.85,
        ao_bottom=0.78,
        ao_top=1.08,
    )
    # Beveled timber cap finial + iron collar bands around post
    m.add_beveled_box("wrought_iron", (post_w + 0.032, 0.085, post_w + 0.032), pos=(0, 0.36, 0), bevel=0.010, uv_scale=2.2)
    m.add_beveled_box("wrought_iron", (post_w + 0.032, 0.085, post_w + 0.032), pos=(0, 1.48, 0), bevel=0.010, uv_scale=2.2)
    m.add_beveled_box("wrought_iron", (post_w + 0.036, 0.11, post_w + 0.036), pos=(0, 1.84, 0), bevel=0.012, uv_scale=2.2)
    m.add_beveled_box("crane_timber", (post_w + 0.05, 0.09, post_w + 0.05), pos=(0, post_h + 0.07, 0), bevel=0.022, uv_scale=1.0, taper_x=-0.22, taper_z=-0.22)

    # 3. Heavy Horizontal Timber Jib Boom Extending Toward -X (to X = -0.96)
    m.add_beveled_box(
        "crane_timber",
        (1.18, 0.185, 0.185),
        pos=(-0.44, 1.84, 0),
        bevel=0.022,
        uv_scale=0.85,
        uv_rotate=True,
        ao_bottom=0.82,
        ao_top=1.08,
    )

    # 4. Chunky Diagonal Timber Knee Brace (bracing from king-post at Y=1.18 up-left into jib boom at X=-0.66, Y=1.84!)
    m.add_beveled_box(
        "crane_timber",
        (0.96, 0.145, 0.145),
        pos=(-0.33, 1.51, 0),
        rot=(0, 0, -math.pi * 0.25),
        bevel=0.018,
        uv_scale=0.9,
        uv_rotate=True,
    )
    # Forged iron cheek straps bolting boom & post
    for sz in (-1, 1):
        m.add_beveled_box("wrought_iron", (0.42, 0.085, 0.022), pos=(-0.18, 1.84, sz * 0.115), bevel=0.006, uv_scale=2.4)
        m.add_rivet("wrought_iron", (-0.02, 1.84, sz * 0.128), (0, 0, sz), radius=0.016, height=0.012)
        m.add_rivet("wrought_iron", (-0.30, 1.84, sz * 0.128), (0, 0, sz), radius=0.016, height=0.012)

    # 5. Iron End-Cap Shackle Bracket at Tip of Boom (X = -0.83, Y = 1.84)
    m.add_beveled_box("wrought_iron", (0.20, 0.225, 0.225), pos=(-0.83, 1.84, 0), bevel=0.014, uv_scale=2.2)
    for sz in (-1, 1):
        m.add_rivet("wrought_iron", (-0.83, 1.84, sz * 0.115), (0, 0, sz), radius=0.018, height=0.014)
    # Hanging iron eye loop beneath tip cap
    eye_pts = [
        (-0.83, 1.75, -0.055),
        (-0.83, 1.69, -0.045),
        (-0.83, 1.66, 0.0),
        (-0.83, 1.69, 0.045),
        (-0.83, 1.75, 0.055),
    ]
    m.add_tube("wrought_iron", eye_pts, 0.020, radial_segments=8, v_scale=4.0)

    # 6. Mounted Hand-Cranked Cargo Winch Drum on Post (Y = 0.92, protruding +X / Z)
    winch_y = 0.92
    winch_x = 0.18
    for sz in (-1, 1):
        # Iron mounting cheek bracket
        m.add_beveled_box("wrought_iron", (0.28, 0.18, 0.028), pos=(0.11, winch_y, sz * 0.138), bevel=0.006, uv_scale=2.2)
        m.add_rivet("wrought_iron", (0.02, winch_y + 0.045, sz * 0.154), (0, 0, sz), radius=0.013, height=0.010)
        m.add_rivet("wrought_iron", (0.02, winch_y - 0.045, sz * 0.154), (0, 0, sz), radius=0.013, height=0.010)

    # Coiled hemp rope drum between iron cheeks (along Z axis)
    drum_prof = [
        (0.095, -0.115, 0.0, 0.80),
        (0.098, -0.05, 0.35, 0.98),
        (0.098, 0.05, 0.65, 1.02),
        (0.095, 0.115, 1.0, 0.82),
    ]
    m.add_lathe("hemp_rope", drum_prof, segments=18, pos=(winch_x, winch_y, 0), rot=(math.pi * 0.5, 0, 0), u_scale=2.5)
    # Iron axle & brass hub cap + crank arm & wooden grip handle on +Z side
    m.add_rivet("aged_brass", (winch_x, winch_y, -0.155), (0, 0, -1), radius=0.030, height=0.022, sides=10)
    m.add_rivet("aged_brass", (winch_x, winch_y, 0.155), (0, 0, 1), radius=0.030, height=0.022, sides=10)
    crank_pts = [
        (winch_x, winch_y, 0.16),
        (winch_x + 0.04, winch_y + 0.21, 0.175),
        (winch_x + 0.04, winch_y + 0.21, 0.31),
    ]
    m.add_tube("wrought_iron", crank_pts, 0.016, radial_segments=8, v_scale=4.0)
    # Wooden handle sleeve on crank grip
    m.add_tube(
        "weathered_timber",
        [(winch_x + 0.04, winch_y + 0.21, 0.20), (winch_x + 0.04, winch_y + 0.21, 0.315)],
        0.024,
        radial_segments=10,
        swap_uv=True,
        v_band=(0.24, 0.36),
    )

    # Taut braided haul rope running from winch drum up to jib tip!
    haul_pts = [
        (winch_x, winch_y + 0.085, 0.0),
        (0.14, 1.96, 0.0),
        (-0.83, 1.96, 0.0),
        (-0.83, 1.72, 0.0),
    ]
    m.add_tube("hemp_rope", haul_pts, 0.020, radial_segments=8, v_scale=4.5)

    m.ground_to_zero()
    return m


# =============================================================================
# PROP 9: 1850s Brick & Timber Harbor Warehouse (harbor_warehouse.glb)
# =============================================================================

def build_harbor_warehouse():
    m = PropMesh("1850s Harbor Cargo Warehouse")

    W = 4.6   # Width along X (front gable facade faces +Z)
    D = 4.0   # Depth along Z
    H_plinth = 0.65
    H_wall = 3.55
    H_gable = 1.95
    y_eave = H_plinth + H_wall

    # 1. Chunky Granite Seawall Stone Foundation Plinth
    m.add_beveled_box(
        "harbor_stone",
        (W + 0.22, H_plinth, D + 0.22),
        pos=(0, H_plinth * 0.5, 0),
        bevel=0.05,
        uv_scale=0.55,
        ao_bottom=0.76,
        ao_top=1.04,
    )

    # 2. Main Victorian Harbor Brick Building Body
    m.add_beveled_box(
        "victorian_brick",
        (W, H_wall, D),
        pos=(0, H_plinth + H_wall * 0.5, 0),
        bevel=0.04,
        uv_scale=0.48,
        ao_bottom=0.84,
        ao_top=1.02,
    )

    # 3. Triangular Brick Gable Ends (Front +Z and Back -Z extruded polygon)
    gable_poly = [(-W * 0.5, 0.0), (W * 0.5, 0.0), (0.0, H_gable)]
    m.add_extruded_poly(
        "victorian_brick",
        gable_poly,
        thickness=D - 0.04,
        bevel=0.02,
        pos=(0, y_eave - 0.02, 0),
        uv_scale=0.45,
        color=(0.98, 0.96, 0.94),
    )

    # 4. Chunky Timber Framing Beams (Corner posts, horizontal belt course, gable struts)
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.add_beveled_box(
                "crane_timber",
                (0.24, H_wall + 0.08, 0.24),
                pos=(sx * (W * 0.5 - 0.04), H_plinth + H_wall * 0.5, sz * (D * 0.5 - 0.04)),
                bevel=0.022,
                uv_scale=0.7,
            )
    # Horizontal timber floor belt beam between lower & upper stories
    m.add_beveled_box(
        "crane_timber",
        (W + 0.16, 0.22, D + 0.16),
        pos=(0, H_plinth + 2.15, 0),
        bevel=0.022,
        uv_scale=0.7,
        uv_rotate=True,
    )
    # Front gable vertical framing posts
    for sx in (-1, 1):
        m.add_beveled_box(
            "crane_timber",
            (0.18, H_gable * 0.72, 0.14),
            pos=(sx * 0.82, y_eave + H_gable * 0.34, D * 0.5 + 0.02),
            bevel=0.018,
            uv_scale=0.8,
        )

    # 5. Steep Overhanging Slate Shingle Gable Roof + Ridge Beam + Timber Bargeboards
    roof_slope = math.atan2(H_gable, W * 0.5)
    rafter_len = math.hypot(W * 0.5, H_gable) + 0.52
    roof_depth = D + 0.68
    roof_t = 0.16
    for side in (-1, 1):
        # Center of each roof plane
        cx = side * (W * 0.25 + 0.08)
        cy = y_eave + H_gable * 0.5 + 0.04
        m.add_beveled_box(
            "slate_roof",
            (rafter_len, roof_t, roof_depth),
            pos=(cx, cy, 0),
            rot=(0, 0, -side * roof_slope),
            bevel=0.025,
            uv_scale=0.58,
            ao_bottom=0.82,
            ao_top=1.08,
        )
    # Chunky ridge cap beam along top peak
    m.add_beveled_box(
        "crane_timber",
        (0.24, 0.22, roof_depth + 0.06),
        pos=(0, y_eave + H_gable + 0.10, 0),
        bevel=0.025,
        uv_scale=0.7,
        uv_rotate=True,
    )

    # 6. Tall Weathered Victorian Brick Chimney Stack on Left Roof Slope
    chim_x, chim_z = -1.25, -0.55
    m.add_beveled_box("victorian_brick", (0.68, 2.25, 0.68), pos=(chim_x, y_eave + 1.15, chim_z), bevel=0.03, uv_scale=0.65)
    m.add_beveled_box("harbor_stone", (0.82, 0.16, 0.82), pos=(chim_x, y_eave + 2.30, chim_z), bevel=0.025, uv_scale=0.8)
    m.add_lathe("wrought_iron", [(0.14, 0, 0, 0.8), (0.12, 0.32, 0.8, 1.0), (0.15, 0.36, 1.0, 1.08)], segments=12, pos=(chim_x, y_eave + 2.38, chim_z), cap_top=True)

    # 7. Ground-Floor Double Timber Cargo Doors (Front +Z) with Iron Hinges
    door_w, door_h = 1.65, 1.95
    door_y = H_plinth + door_h * 0.5
    door_z = D * 0.5 + 0.03
    # Heavy stone threshold & timber door surround
    m.add_beveled_box("harbor_stone", (door_w + 0.36, 0.16, 0.42), pos=(0, H_plinth - 0.04, door_z + 0.08), bevel=0.025, uv_scale=0.8)
    m.add_beveled_box("crane_timber", (door_w + 0.24, door_h + 0.14, 0.14), pos=(0, door_y + 0.05, door_z - 0.01), bevel=0.02, uv_scale=0.7)
    # Left & right wooden cargo door leaves
    for sx in (-1, 1):
        m.add_beveled_box("weathered_timber", (door_w * 0.48, door_h - 0.06, 0.09), pos=(sx * door_w * 0.25, door_y, door_z + 0.04), bevel=0.016, uv_scale=0.85, uv_rotate=True)
        for hy in (-0.52, 0.48):
            m.add_beveled_box("wrought_iron", (0.48, 0.075, 0.035), pos=(sx * (door_w * 0.34), door_y + hy, door_z + 0.085), bevel=0.008, uv_scale=2.0)

    # 8. Upper Loft Loading Hatch Door + Projecting Gable Hoist Beam!
    loft_y = H_plinth + 3.05
    m.add_beveled_box("crane_timber", (1.28, 1.48, 0.14), pos=(0, loft_y, door_z - 0.01), bevel=0.02, uv_scale=0.8)
    m.add_beveled_box("weathered_timber", (1.06, 1.28, 0.09), pos=(0, loft_y, door_z + 0.04), bevel=0.015, uv_scale=0.9)
    # Projecting gable hoist beam under roof apex
    hoist_y = y_eave + H_gable - 0.36
    m.add_beveled_box("crane_timber", (0.20, 0.20, 1.25), pos=(0, hoist_y, D * 0.5 + 0.42), bevel=0.02, uv_scale=0.8)
    m.add_beveled_box("wrought_iron", (0.24, 0.24, 0.14), pos=(0, hoist_y, D * 0.5 + 0.96), bevel=0.012, uv_scale=2.2)

    # 9. Warm Glowing Multi-Pane Victorian Windows (Front + Sides)
    def add_glowing_window(wx, wy, wz, rot_y_ang=0.0, ww=0.84, wh=1.08):
        # Stone sill
        m.add_beveled_box("harbor_stone", (ww + 0.20, 0.12, 0.22), pos=(wx, wy - wh * 0.5 - 0.04, wz), rot=(0, rot_y_ang, 0), bevel=0.018, uv_scale=0.9)
        # Timber outer frame
        m.add_beveled_box("crane_timber", (ww + 0.12, wh + 0.12, 0.12), pos=(wx, wy, wz), rot=(0, rot_y_ang, 0), bevel=0.016, uv_scale=0.9)
        # Warm glowing amber glass panel (using Nano Banana lantern_glass!)
        fwd = (math.sin(rot_y_ang) * 0.068, 0.0, math.cos(rot_y_ang) * 0.068)
        m.add_panel_quad("lantern_glass", ww - 0.06, wh - 0.06, pos=(wx + fwd[0], wy, wz + fwd[2]), rot=(0, rot_y_ang, 0), uv_rect=(0.1, 0.12, 0.9, 0.88), color=(1.0, 0.94, 0.82))
        # Mullion crossbars over glass
        m.add_beveled_box("crane_timber", (0.06, wh, 0.05), pos=(wx + fwd[0] * 1.12, wy, wz + fwd[2] * 1.12), rot=(0, rot_y_ang, 0), bevel=0.008)
        m.add_beveled_box("crane_timber", (ww, 0.06, 0.05), pos=(wx + fwd[0] * 1.12, wy, wz + fwd[2] * 1.12), rot=(0, rot_y_ang, 0), bevel=0.008)

    # Front upper flanking windows & lower flanking windows
    for sx in (-1, 1):
        add_glowing_window(sx * 1.52, H_plinth + 1.22, D * 0.5 + 0.03, 0.0, ww=0.76, wh=0.96)
        add_glowing_window(sx * 1.48, H_plinth + 3.02, D * 0.5 + 0.03, 0.0, ww=0.72, wh=0.92)
    # Side windows (+X and -X walls)
    for sx in (-1, 1):
        ang = math.pi * 0.5 if sx > 0 else -math.pi * 0.5
        for sz in (-0.95, 0.95):
            add_glowing_window(sx * (W * 0.5 + 0.03), H_plinth + 1.25, sz, ang, ww=0.80, wh=0.98)
            add_glowing_window(sx * (W * 0.5 + 0.03), H_plinth + 3.00, sz, ang, ww=0.74, wh=0.90)

    m.ground_to_zero()
    return m


# =============================================================================
# PROP 10: 1850s Wooden Cargo Cutter / Sailing Vessel (sailing_vessel.glb)
# =============================================================================

def build_sailing_vessel():
    m = PropMesh("1850s Merchant Sailing Vessel")

    # Vessel oriented lengthwise along Z (Bow at +Z = +4.4, Stern at -Z = -4.2)
    # Waterline roughly at Y = 0.72 so keel rests at Y = 0 on turntable and floats nicely in harbor!
    L_half = 4.35
    beam_max = 1.48
    n_z = 22
    n_v = 11  # keel -> bilge -> gunwale

    def hull_half_beam(u):
        """u in [-1 (stern), +1 (bow)] -> half-width factor in [0..1]."""
        if u >= 0:
            # Graceful fuller merchant bow tapering to sharp prow at u=1
            return max(0.02, (1.0 - (u ** 1.85)) ** 0.72)
        else:
            # Slightly narrower boxy Victorian transom stern (u=-1 has width ~0.58)
            t = -u
            return 1.0 - 0.44 * (t ** 1.7)

    def sheer_y(u):
        """Classic upward curve (sheer) higher at bow & stern."""
        return 1.42 + 0.44 * (u * u) + (0.14 if u < 0 else 0.08) * abs(u)

    def keel_y(u):
        if u > 0.72:
            t = (u - 0.72) / 0.28
            return 0.04 + 0.65 * (t ** 2.2)
        return 0.04

    # 1. Sculpted Planked Ship Hull (Left & Right sides lofted cleanly with outward normals!)
    pb_hull = m.prim("ship_hull")
    for side in (-1, 1):
        grid_p = []
        for iz in range(n_z + 1):
            u = -1.0 + 2.0 * (iz / n_z)
            z = u * L_half
            hb = beam_max * hull_half_beam(u)
            y_bot = keel_y(u)
            y_top = sheer_y(u)
            row = []
            for iv in range(n_v + 1):
                fv = iv / n_v  # 0 = keel, 1 = gunwale top
                # Rounded wineglass/chunky merchant bilge cross-section with slight tumblehome at top
                width_prof = math.sin(fv * math.pi * 0.62) ** 0.68
                if fv > 0.75:
                    width_prof *= (1.0 - 0.08 * ((fv - 0.75) / 0.25))
                x = side * max(0.02, hb * width_prof)
                y = y_bot + (y_top - y_bot) * (fv ** 0.88)
                # Darker wet tarred hull near waterline, brighter salt-worn upper planks
                sh = 0.62 + 0.44 * fv
                row.append(((x, y, z), (iz / n_z * 3.2, 1.0 - fv * 1.15), sh))
            grid_p.append(row)

        grid_idx = []
        for iz in range(n_z + 1):
            iz0, iz1 = max(0, iz - 1), min(n_z, iz + 1)
            row_i = []
            for iv in range(n_v + 1):
                iv0, iv1 = max(0, iv - 1), min(n_v, iv + 1)
                p, uv, sh = grid_p[iz][iv]
                dz = v_sub(grid_p[iz1][iv][0], grid_p[iz0][iv][0])
                dv = v_sub(grid_p[iz][iv1][0], grid_p[iz][iv0][0])
                # For side=+1 (+X): dz is +Z, dv is +Y -> dv x dz = (+Y) x (+Z) = +X (OUTWARD!)
                # For side=-1 (-X): dz x dv = -X (OUTWARD!)
                wn = v_norm(v_cross(dv, dz) if side > 0 else v_cross(dz, dv))
                vc = (clamp(sh, 0, 1), clamp(sh * 1.02, 0, 1), clamp(sh * 1.05, 0, 1), 1.0)
                row_i.append(pb_hull.add_vertex(p, wn, uv, vc))
            grid_idx.append(row_i)

        for iz in range(n_z):
            for iv in range(n_v):
                a, b = grid_idx[iz][iv], grid_idx[iz + 1][iv]
                c, d = grid_idx[iz + 1][iv + 1], grid_idx[iz][iv + 1]
                if side > 0:
                    # dv x dz outward -> (a, d, c, b)
                    pb_hull.add_quad(a, d, c, b)
                else:
                    pb_hull.add_quad(a, b, c, d)

    # Stern Transom Flat Cap at Z = -L_half
    z_st = -L_half
    hb_st = beam_max * hull_half_beam(-1.0)
    y_st_top = sheer_y(-1.0)
    transom_poly = [
        (-hb_st * 0.45, 0.14),
        (hb_st * 0.45, 0.14),
        (hb_st * 0.94, y_st_top * 0.65),
        (hb_st * 0.90, y_st_top),
        (-hb_st * 0.90, y_st_top),
        (-hb_st * 0.94, y_st_top * 0.65),
    ]
    m.add_extruded_poly("ship_hull", transom_poly, thickness=0.22, bevel=0.04, pos=(0, 0, z_st + 0.08), uv_scale=0.6)

    # 2. Timber Main Deck Floor (`pier_planks`) + Chunky Oak Gunwale Cap Rails (`crane_timber`)
    pb_deck = m.prim("pier_planks")
    deck_rows = []
    for iz in range(n_z + 1):
        u = -1.0 + 2.0 * (iz / n_z)
        z = u * L_half
        hb = beam_max * hull_half_beam(u) * 0.90
        y_d = sheer_y(u) - 0.24
        row = []
        for ix, fx in enumerate((-1.0, 0.0, 1.0)):
            wp = (fx * hb, y_d + (0.04 if fx == 0 else 0.0), z)
            row.append(pb_deck.add_vertex(wp, (0, 1, 0), (fx * 1.1 + 1.1, iz / n_z * 3.5), (0.94, 0.92, 0.90, 1.0)))
        deck_rows.append(row)
    for iz in range(n_z):
        # +Y normal: (iz, 0)->(iz+1, 0)->(iz+1, 1)->(iz, 1) -> (+Z) x (+X) = +Y!
        for c in range(2):
            pb_deck.add_quad(deck_rows[iz][c], deck_rows[iz + 1][c], deck_rows[iz + 1][c + 1], deck_rows[iz][c + 1])

    # Chunky beveled gunwale cap rails running along both sides of hull top
    for side in (-1, 1):
        rail_pts = []
        for iz in range(n_z + 1):
            u = -1.0 + 2.0 * (iz / n_z)
            hb = beam_max * hull_half_beam(u) * 0.94
            rail_pts.append((side * hb, sheer_y(u) + 0.02, u * L_half))
        m.add_tube("crane_timber", rail_pts, 0.075, radial_segments=8, swap_uv=True, v_scale=0.8)

    # Chunky keel beam & curved prow stempost + stern rudder
    m.add_beveled_box("crane_timber", (0.20, 0.28, 7.0), pos=(0, 0.14, -0.2), bevel=0.03, uv_scale=0.6)
    m.add_beveled_box("crane_timber", (0.14, 1.25, 0.62), pos=(0, 0.68, -L_half - 0.24), bevel=0.025, uv_scale=0.8)

    # 3. Aft Wooden Deckhouse Cabin with Glowing Stern & Side Cabin Windows
    cab_y = 1.68
    cab_z = -2.55
    m.add_beveled_box("weathered_timber", (1.62, 0.92, 1.95), pos=(0, cab_y + 0.32, cab_z), bevel=0.04, uv_scale=0.75)
    m.add_beveled_box("crane_timber", (1.76, 0.14, 2.10), pos=(0, cab_y + 0.80, cab_z), bevel=0.03, uv_scale=0.75, uv_rotate=True)
    # Glowing amber stern cabin windows
    for sx in (-0.42, 0.0, 0.42):
        m.add_panel_quad("lantern_glass", 0.28, 0.34, pos=(sx, cab_y + 0.42, cab_z - 0.99), rot=(0, math.pi, 0), uv_rect=(0.15, 0.15, 0.85, 0.85))
    # Main deck cargo hatch coaming + grating
    m.add_beveled_box("crane_timber", (1.28, 0.26, 1.45), pos=(0, 1.32, 0.65), bevel=0.03, uv_scale=0.8)
    m.add_beveled_box("weathered_timber", (1.10, 0.10, 1.28), pos=(0, 1.46, 0.65), bevel=0.02, uv_scale=0.9)

    # 4. Angled Timber Bowsprit Spar & Iron Collar
    m.add_tube("crane_timber", [(0, 1.72, 3.35), (0, 2.55, 6.25)], [0.115, 0.055], radial_segments=10, swap_uv=True, v_scale=0.6)
    m.add_beveled_box("wrought_iron", (0.28, 0.28, 0.16), pos=(0, 1.96, 4.20), rot=(-0.28, 0, 0), bevel=0.02)

    # 5. Tall Tapered Mainmast & Foremast + Crow's Nests + Horizontal Yardarms
    def add_billowing_sail(z_mast, y_top, y_bot, half_w_top, half_w_bot, belly_z=0.58):
        """Creates a chunky double-sided billowing 3D canvas square sail curving forward (+Z)."""
        pb_s = m.prim("sail_cloth")
        nu, nv = 10, 8
        for flip in (False, True):
            grid_p = []
            for iv in range(nv + 1):
                fv = iv / nv  # 0=top yard, 1=bottom foot
                y = y_top + (y_bot - y_top) * fv
                hw = half_w_top + (half_w_bot - half_w_top) * fv
                row = []
                for iu in range(nu + 1):
                    fu = iu / nu  # 0..1 across width
                    x = (fu - 0.5) * 2.0 * hw
                    # Wind-filled belly bulge peaking in the middle of the sail
                    bulge = math.sin(fv * math.pi) * (0.35 + 0.65 * math.sin(fu * math.pi))
                    z = z_mast + 0.16 + belly_z * bulge + (0.015 if not flip else -0.015)
                    sh = 0.86 + 0.20 * (1.0 - fv) + 0.08 * bulge
                    row.append(((x, y, z), (fu, fv), sh))
                grid_p.append(row)

            g_idx = []
            for iv in range(nv + 1):
                iv0, iv1 = max(0, iv - 1), min(nv, iv + 1)
                row_i = []
                for iu in range(nu + 1):
                    iu0, iu1 = max(0, iu - 1), min(nu, iu + 1)
                    p, uv, sh = grid_p[iv][iu]
                    du = v_sub(grid_p[iv][iu1][0], grid_p[iv][iu0][0])
                    dv = v_sub(grid_p[iv1][iu][0], grid_p[iv0][iu][0])
                    # du = +X, dv = -Y -> du x dv = -Z; so dv x du = +Z (front face)
                    wn = v_norm(v_cross(dv, du) if not flip else v_cross(du, dv))
                    vc = (clamp(sh, 0, 1), clamp(sh * 0.99, 0, 1), clamp(sh * 0.95, 0, 1), 1.0)
                    row_i.append(pb_s.add_vertex(p, wn, uv, vc))
                g_idx.append(row_i)

            for iv in range(nv):
                for iu in range(nu):
                    a, b = g_idx[iv][iu], g_idx[iv][iu + 1]
                    c, d = g_idx[iv + 1][iu + 1], g_idx[iv + 1][iu]
                    if not flip:
                        pb_s.add_quad(a, d, c, b)
                    else:
                        pb_s.add_quad(a, b, c, d)

    # Mainmast (center-aft, Z = -0.55, height = 7.2 m)
    zm = -0.55
    m.add_tube("crane_timber", [(0, 1.20, zm), (0, 7.35, zm - 0.16)], [0.165, 0.068], radial_segments=12, swap_uv=True, v_scale=0.5)
    # Crow's nest platform on mainmast
    m.add_beveled_box("crane_timber", (0.86, 0.16, 0.72), pos=(0, 5.15, zm - 0.10), bevel=0.03, uv_scale=0.9)
    # Mainmast lower & upper yardarms + billowing sails
    m.add_tube("crane_timber", [(-2.05, 4.75, zm + 0.14), (2.05, 4.75, zm + 0.14)], [0.055, 0.095], radial_segments=10, swap_uv=True, v_scale=0.6)
    m.add_tube("crane_timber", [(-1.42, 6.45, zm + 0.06), (1.42, 6.45, zm + 0.06)], [0.045, 0.072], radial_segments=10, swap_uv=True, v_scale=0.6)
    add_billowing_sail(zm, 4.72, 2.55, 1.85, 1.98, belly_z=0.62)
    add_billowing_sail(zm - 0.08, 6.42, 5.05, 1.28, 1.52, belly_z=0.45)

    # Foremast (forward, Z = 2.15, height = 5.9 m)
    zf = 2.15
    m.add_tube("crane_timber", [(0, 1.35, zf), (0, 6.05, zf - 0.10)], [0.135, 0.058], radial_segments=12, swap_uv=True, v_scale=0.5)
    m.add_tube("crane_timber", [(-1.62, 4.25, zf + 0.12), (1.62, 4.25, zf + 0.12)], [0.048, 0.080], radial_segments=10, swap_uv=True, v_scale=0.6)
    add_billowing_sail(zf, 4.22, 2.45, 1.48, 1.60, belly_z=0.52)

    # Triangular Jib Sail stretched from Foremast head to Bowsprit tip!
    pb_s = m.prim("sail_cloth")
    jib_p0 = (0.0, 5.45, zf + 0.04)
    jib_p1 = (0.0, 2.52, 6.05)
    jib_p2 = (0.0, 2.12, 3.15)
    for sx in (-1, 1):
        off = (sx * 0.02, 0.0, 0.0)
        v0 = pb_s.add_vertex(v_add(jib_p0, off), (sx, 0, 0), (0.5, 0.0), (1.0, 0.98, 0.94, 1.0))
        v1 = pb_s.add_vertex(v_add(jib_p1, off), (sx, 0, 0), (1.0, 1.0), (0.94, 0.92, 0.88, 1.0))
        v2 = pb_s.add_vertex(v_add(jib_p2, off), (sx, 0, 0), (0.0, 0.9), (0.90, 0.88, 0.84, 1.0))
        if sx > 0:
            pb_s.add_tri(v0, v2, v1)
        else:
            pb_s.add_tri(v0, v1, v2)

    # 6. Braided Hemp Standing Rigging (Shrouds, Forestays, Backstays)
    stays = [
        [(0, 5.65, zf), (0, 2.55, 6.15)],           # Fore-bowsprit stay
        [(0, 7.10, zm - 0.14), (0, 5.85, zf - 0.08)], # Topmast stay
        [(0, 5.15, zm - 0.10), (0, 1.90, -3.95)],   # Aft backstay
    ]
    for side in (-1, 1):
        stays.append([(side * 1.28, 1.52, zm - 0.20), (side * 0.12, 5.12, zm - 0.10)])
        stays.append([(side * 1.24, 1.52, zm + 0.25), (side * 0.12, 5.12, zm - 0.10)])
        stays.append([(side * 1.02, 1.56, zf - 0.15), (side * 0.10, 4.35, zf - 0.06)])
        stays.append([(side * 0.95, 1.58, zf + 0.25), (side * 0.10, 4.35, zf - 0.06)])
    for s_pts in stays:
        m.add_tube("hemp_rope", s_pts, 0.022, radial_segments=6, v_scale=3.0)

    m.ground_to_zero()
    return m


# =============================================================================
# GLB 2.0 Binary Exporter (with embedded JPEG/PNG PBR textures)
# =============================================================================

MATERIALS_CONFIG = {
    "weathered_timber": {
        "albedo": ("weathered_timber_albedo.jpg", "image/jpeg"),
        "normal": ("weathered_timber_normal.png", "image/png"),
        "mr": ("weathered_timber_mr.png", "image/png"),
        "metallic": 1.0,
        "roughness": 1.0,
        "normal_scale": 0.85,
    },
    "anchor_wood": {
        "albedo": ("anchor_wood_albedo.jpg", "image/jpeg"),
        "normal": ("anchor_wood_normal.png", "image/png"),
        "mr": ("anchor_wood_mr.png", "image/png"),
        "metallic": 1.0,
        "roughness": 1.0,
        "normal_scale": 0.90,
    },
    "crate_panel": {
        "albedo": ("crate_panel_albedo.jpg", "image/jpeg"),
        "normal": ("crate_panel_normal.png", "image/png"),
        "mr": ("crate_panel_mr.png", "image/png"),
        "metallic": 1.0,
        "roughness": 1.0,
        "normal_scale": 0.92,
    },
    "barrel_staves": {
        "albedo": ("barrel_staves_albedo.jpg", "image/jpeg"),
        "normal": ("barrel_staves_normal.png", "image/png"),
        "mr": ("barrel_staves_mr.png", "image/png"),
        "metallic": 1.0,
        "roughness": 1.0,
        "normal_scale": 0.95,
    },
    "wrought_iron": {
        "albedo": ("wrought_iron_albedo.jpg", "image/jpeg"),
        "normal": ("wrought_iron_normal.png", "image/png"),
        "mr": ("wrought_iron_mr.png", "image/png"),
        "metallic": 1.0,
        "roughness": 1.0,
        "normal_scale": 0.80,
    },
    "hemp_rope": {
        "albedo": ("hemp_rope_albedo.jpg", "image/jpeg"),
        "normal": ("hemp_rope_normal.png", "image/png"),
        "mr": ("hemp_rope_mr.png", "image/png"),
        "metallic": 1.0,
        "roughness": 1.0,
        "normal_scale": 1.05,
    },
    "aged_brass": {
        "albedo": ("aged_brass_albedo.jpg", "image/jpeg"),
        "normal": ("aged_brass_normal.png", "image/png"),
        "mr": ("aged_brass_mr.png", "image/png"),
        "metallic": 1.0,
        "roughness": 1.0,
        "normal_scale": 0.65,
    },
    "lantern_glass": {
        "albedo": ("lantern_glass_albedo.jpg", "image/jpeg"),
        "normal": ("lantern_glass_normal.png", "image/png"),
        "mr": ("lantern_glass_mr.png", "image/png"),
        "metallic": 0.0,
        "roughness": 1.0,
        "normal_scale": 0.45,
        "emissive_from_albedo": True,
        "emissive_factor": [1.0, 0.72, 0.28],
    },
    "lantern_flame": {
        "base_color_factor": [1.0, 0.95, 0.70, 1.0],
        "metallic": 0.0,
        "roughness": 1.0,
        "emissive_factor": [1.0, 0.88, 0.45],
    },
    "pier_planks": {
        "albedo": ("pier_planks_albedo.jpg", "image/jpeg"),
        "normal": ("pier_planks_normal.png", "image/png"),
        "mr": ("pier_planks_mr.png", "image/png"),
        "metallic": 1.0,
        "roughness": 1.0,
        "normal_scale": 0.90,
    },
    "crane_timber": {
        "albedo": ("crane_timber_albedo.jpg", "image/jpeg"),
        "normal": ("crane_timber_normal.png", "image/png"),
        "mr": ("crane_timber_mr.png", "image/png"),
        "metallic": 1.0,
        "roughness": 1.0,
        "normal_scale": 0.92,
    },
    "burlap_sack": {
        "albedo": ("burlap_sack_albedo.jpg", "image/jpeg"),
        "normal": ("burlap_sack_normal.png", "image/png"),
        "mr": ("burlap_sack_mr.png", "image/png"),
        "metallic": 1.0,
        "roughness": 1.0,
        "normal_scale": 0.85,
    },
    "harbor_stone": {
        "albedo": ("harbor_stone_albedo.jpg", "image/jpeg"),
        "normal": ("harbor_stone_normal.png", "image/png"),
        "mr": ("harbor_stone_mr.png", "image/png"),
        "metallic": 1.0,
        "roughness": 1.0,
        "normal_scale": 0.95,
    },
    "victorian_brick": {
        "albedo": ("victorian_brick_albedo.jpg", "image/jpeg"),
        "normal": ("victorian_brick_normal.png", "image/png"),
        "mr": ("victorian_brick_mr.png", "image/png"),
        "metallic": 1.0,
        "roughness": 1.0,
        "normal_scale": 0.95,
    },
    "slate_roof": {
        "albedo": ("slate_roof_albedo.jpg", "image/jpeg"),
        "normal": ("slate_roof_normal.png", "image/png"),
        "mr": ("slate_roof_mr.png", "image/png"),
        "metallic": 1.0,
        "roughness": 1.0,
        "normal_scale": 0.92,
    },
    "ship_hull": {
        "albedo": ("ship_hull_albedo.jpg", "image/jpeg"),
        "normal": ("ship_hull_normal.png", "image/png"),
        "mr": ("ship_hull_mr.png", "image/png"),
        "metallic": 1.0,
        "roughness": 1.0,
        "normal_scale": 0.90,
    },
    "sail_cloth": {
        "albedo": ("sail_cloth_albedo.jpg", "image/jpeg"),
        "normal": ("sail_cloth_normal.png", "image/png"),
        "mr": ("sail_cloth_mr.png", "image/png"),
        "metallic": 1.0,
        "roughness": 1.0,
        "normal_scale": 0.65,
    },
}


def export_glb(prop_mesh: PropMesh, out_path: Path):
    bin_buf = bytearray()
    buffer_views = []
    accessors = []
    images = []
    textures = []
    materials = []
    mat_name_to_idx = {}

    def align4():
        rem = len(bin_buf) % 4
        if rem:
            bin_buf.extend(b"\x00" * (4 - rem))

    def append_bytes(data: bytes, target=None):
        align4()
        offset = len(bin_buf)
        bin_buf.extend(data)
        bv = {"buffer": 0, "byteOffset": offset, "byteLength": len(data)}
        if target is not None:
            bv["target"] = target
        idx = len(buffer_views)
        buffer_views.append(bv)
        return idx

    # Helper to embed image + texture
    image_cache = {}
    def add_texture_file(filename, mime):
        if filename in image_cache:
            return image_cache[filename]
        raw = (TEX_DIR / filename).read_bytes()
        bv_idx = append_bytes(raw)
        img_idx = len(images)
        images.append({"bufferView": bv_idx, "mimeType": mime, "name": filename})
        tex_idx = len(textures)
        textures.append({"sampler": 0, "source": img_idx})
        image_cache[filename] = tex_idx
        return tex_idx

    # Build glTF materials only for materials used in this prop
    for mat_name in prop_mesh.prims.keys():
        cfg = MATERIALS_CONFIG[mat_name]
        pbr = {
            "metallicFactor": cfg.get("metallic", 0.0),
            "roughnessFactor": cfg.get("roughness", 0.85),
        }
        if "base_color_factor" in cfg:
            pbr["baseColorFactor"] = cfg["base_color_factor"]
        albedo_tex = None
        if "albedo" in cfg:
            albedo_tex = add_texture_file(*cfg["albedo"])
            pbr["baseColorTexture"] = {"index": albedo_tex}
        if "mr" in cfg:
            mr_tex = add_texture_file(*cfg["mr"])
            pbr["metallicRoughnessTexture"] = {"index": mr_tex}

        mat_def = {
            "name": mat_name,
            "pbrMetallicRoughness": pbr,
        }
        if "normal" in cfg:
            norm_tex = add_texture_file(*cfg["normal"])
            mat_def["normalTexture"] = {"index": norm_tex, "scale": cfg.get("normal_scale", 1.0)}
        if cfg.get("emissive_from_albedo") and albedo_tex is not None:
            mat_def["emissiveTexture"] = {"index": albedo_tex}
            mat_def["emissiveFactor"] = cfg.get("emissive_factor", [1.0, 1.0, 1.0])
        elif "emissive_factor" in cfg:
            mat_def["emissiveFactor"] = cfg["emissive_factor"]

        mat_name_to_idx[mat_name] = len(materials)
        materials.append(mat_def)

    # Pack mesh primitives
    gltf_primitives = []
    for mat_name, prim in prop_mesh.prims.items():
        if not prim.indices:
            continue
        n_v = len(prim.positions)

        # POSITION (VEC3 float32, with required min/max)
        pos_bytes = bytearray(n_v * 12)
        min_p = [1e9, 1e9, 1e9]
        max_p = [-1e9, -1e9, -1e9]
        for i, (x, y, z) in enumerate(prim.positions):
            struct.pack_into("<3f", pos_bytes, i * 12, x, y, z)
            if x < min_p[0]: min_p[0] = x
            if y < min_p[1]: min_p[1] = y
            if z < min_p[2]: min_p[2] = z
            if x > max_p[0]: max_p[0] = x
            if y > max_p[1]: max_p[1] = y
            if z > max_p[2]: max_p[2] = z
        pos_bv = append_bytes(bytes(pos_bytes), target=34962)
        pos_acc = len(accessors)
        accessors.append({
            "bufferView": pos_bv,
            "componentType": 5126,
            "count": n_v,
            "type": "VEC3",
            "min": [round(v, 6) for v in min_p],
            "max": [round(v, 6) for v in max_p],
        })

        # NORMAL (VEC3 float32)
        norm_bytes = bytearray(n_v * 12)
        for i, (nx, ny, nz) in enumerate(prim.normals):
            struct.pack_into("<3f", norm_bytes, i * 12, nx, ny, nz)
        norm_bv = append_bytes(bytes(norm_bytes), target=34962)
        norm_acc = len(accessors)
        accessors.append({
            "bufferView": norm_bv,
            "componentType": 5126,
            "count": n_v,
            "type": "VEC3",
        })

        # TEXCOORD_0 (VEC2 float32)
        uv_bytes = bytearray(n_v * 8)
        for i, (u, v) in enumerate(prim.uvs):
            struct.pack_into("<2f", uv_bytes, i * 8, u, v)
        uv_bv = append_bytes(bytes(uv_bytes), target=34962)
        uv_acc = len(accessors)
        accessors.append({
            "bufferView": uv_bv,
            "componentType": 5126,
            "count": n_v,
            "type": "VEC2",
        })

        # COLOR_0 (VEC4 float32)
        col_bytes = bytearray(n_v * 16)
        for i, (r, g, b, a) in enumerate(prim.colors):
            struct.pack_into("<4f", col_bytes, i * 16, r, g, b, a)
        col_bv = append_bytes(bytes(col_bytes), target=34962)
        col_acc = len(accessors)
        accessors.append({
            "bufferView": col_bv,
            "componentType": 5126,
            "count": n_v,
            "type": "VEC4",
        })

        # INDICES (SCALAR uint32)
        n_i = len(prim.indices)
        idx_bytes = struct.pack(f"<{n_i}I", *prim.indices)
        idx_bv = append_bytes(idx_bytes, target=34963)
        idx_acc = len(accessors)
        accessors.append({
            "bufferView": idx_bv,
            "componentType": 5125,
            "count": n_i,
            "type": "SCALAR",
        })

        gltf_primitives.append({
            "attributes": {
                "POSITION": pos_acc,
                "NORMAL": norm_acc,
                "TEXCOORD_0": uv_acc,
                "COLOR_0": col_acc,
            },
            "indices": idx_acc,
            "material": mat_name_to_idx[mat_name],
        })

    align4()

    gltf = {
        "asset": {
            "version": "2.0",
            "generator": "dock1850s build_props.py (Nano Banana painterly pipeline)",
        },
        "scene": 0,
        "scenes": [{"name": prop_mesh.name, "nodes": [0]}],
        "nodes": [{"name": prop_mesh.name, "mesh": 0}],
        "meshes": [{"name": prop_mesh.name, "primitives": gltf_primitives}],
        "materials": materials,
        "textures": textures,
        "images": images,
        "samplers": [{
            "magFilter": 9729,   # LINEAR
            "minFilter": 9987,   # LINEAR_MIPMAP_LINEAR
            "wrapS": 10497,      # REPEAT
            "wrapT": 10497,      # REPEAT
        }],
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_buf)}],
    }

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    # Pad JSON chunk with spaces (0x20) to 4-byte boundary per GLB 2.0 spec
    pad_j = (4 - (len(json_bytes) % 4)) % 4
    json_bytes += b" " * pad_j

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_buf)
    header = struct.pack("<3I", 0x46546C67, 2, total_len)
    json_chunk = struct.pack("<2I", len(json_bytes), 0x4E4F534A) + json_bytes
    bin_chunk = struct.pack("<2I", len(bin_buf), 0x004E4942) + bytes(bin_buf)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(header + json_chunk + bin_chunk)
    v_cnt, t_cnt = prop_mesh.stats()
    print(f"Exported {out_path.name:22s} | {v_cnt:5d} verts | {t_cnt:5d} tris | {total_len / 1024:6.1f} KB")


def main():
    builders = [
        ("cargo_crate.glb", build_cargo_crate),
        ("oak_barrel.glb", build_oak_barrel),
        ("mooring_bollard.glb", build_mooring_bollard),
        ("oil_lantern.glb", build_oil_lantern),
        ("sack_barrow.glb", build_sack_barrow),
        ("pulley_hook.glb", build_pulley_hook),
        ("grain_sacks.glb", build_grain_sacks),
        ("jib_crane.glb", build_jib_crane),
        ("harbor_warehouse.glb", build_harbor_warehouse),
        ("sailing_vessel.glb", build_sailing_vessel),
    ]
    for filename, fn in builders:
        mesh = fn()
        export_glb(mesh, OUT_DIR / filename)


if __name__ == "__main__":
    main()
