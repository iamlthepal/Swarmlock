// The visible shaft of a flashlight in dusty air: brightest near the lamp, soft at its edges, broken up by drifting dust.
Shader "Swarmlock/Beam" {
    Properties { _Color("Color", Color) = (1,.95,.85,1) _Strength("Strength", Float) = .1 _Len("Length", Float) = 10 }
    SubShader {
        Tags { "RenderType"="Transparent" "Queue"="Transparent+10" "RenderPipeline"="UniversalPipeline" }
        Pass {
            Blend One One ZWrite Off Cull Back
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            CBUFFER_START(UnityPerMaterial) float4 _Color; float _Strength; float _Len; CBUFFER_END
            struct A { float4 p : POSITION; float3 n : NORMAL; };
            struct V { float4 c : SV_POSITION; float3 w : TEXCOORD0; float3 n : TEXCOORD1; float z : TEXCOORD2; };
            V vert(A i) { V o; o.w = TransformObjectToWorld(i.p.xyz); o.c = TransformWorldToHClip(o.w); o.n = TransformObjectToWorldNormal(i.n); o.z = i.p.z; return o; }
            float hash(float3 p) { p = frac(p * .3183 + .1); p *= 17; return frac(p.x * p.y * p.z * (p.x + p.y + p.z)); }
            float noise(float3 x) { float3 i = floor(x), f = frac(x); f = f * f * (3 - 2 * f); return lerp(lerp(lerp(hash(i), hash(i + float3(1,0,0)), f.x), lerp(hash(i + float3(0,1,0)), hash(i + float3(1,1,0)), f.x), f.y), lerp(lerp(hash(i + float3(0,0,1)), hash(i + float3(1,0,1)), f.x), lerp(hash(i + float3(0,1,1)), hash(i + float3(1,1,1)), f.x), f.y), f.z); }
            half4 frag(V i) : SV_Target {
                float3 v = normalize(GetWorldSpaceViewDir(i.w)); float edge = pow(saturate(abs(dot(normalize(i.n), v))), 2.2);
                float d = i.z * _Len, fall = 1 / (1 + d * d * .10) * (1 - smoothstep(.55, 1, i.z)) * smoothstep(0, .05, i.z);
                float dust = .55 + .9 * noise(i.w * 1.3 + float3(_Time.y * .12, -_Time.y * .07, _Time.y * .09)) * noise(i.w * 3.1 - _Time.y * .15);
                float ground = smoothstep(0, .9, i.w.y), eye = smoothstep(.4, 2.5, distance(i.w, _WorldSpaceCameraPos));
                return half4(_Color.rgb * _Strength * edge * fall * dust * ground * eye, 0);
            }
            ENDHLSL
        }
    }
}
