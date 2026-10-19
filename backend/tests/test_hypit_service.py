import pytest
import services.hypit_service as hypit_service


def test_parse_svml_valid():
    raw_svml = """<svml>
  <Meta title="Test Video" aspectRatio="9:16" duration="15" />
  <Script>
    <Line id="1" character="Host" voice="adam">Hello world!</Line>
    <Line id="2" character="Host" voice="adam">This is a test.</Line>
  </Script>
  <MediaTrack>
    <Media id="m1" type="b-roll" src="sample.mp4" anchor="Hello" />
  </MediaTrack>
  <CaptionTrack preset="hormozi" highlightColor="#FF0000" fontSize="40" />
</svml>"""
    
    res = hypit_service.parse_svml(raw_svml)
    assert res["valid"] is True
    assert res["meta"]["title"] == "Test Video"
    assert res["meta"]["duration"] == 15.0
    assert len(res["script"]) == 2
    assert res["script"][0]["text"] == "Hello world!"
    assert len(res["media"]) == 1
    assert res["caption"]["preset"] == "hormozi"


def test_generate_svml_from_prompt():
    prompt = "Artificial Intelligence breakthroughs"
    res = hypit_service.generate_svml_from_prompt(prompt, "viral-ranking")
    assert "svml" in res
    assert "<svml>" in res["svml"]
    assert prompt[:20] in res["svml"]
    assert res["parsed"]["valid"] is True


def test_svml_to_timeline():
    raw_svml = """<svml>
  <Meta title="Timeline Test" aspectRatio="9:16" duration="20" />
  <Script>
    <Line id="1">First line</Line>
    <Line id="2">Second line</Line>
  </Script>
</svml>"""
    parsed = hypit_service.parse_svml(raw_svml)
    timeline = hypit_service.svml_to_shortscraft_timeline(parsed)
    assert timeline["duration"] == 20.0
    assert len(timeline["segments"]) == 2
    assert timeline["segments"][0]["duration"] == 10.0
    assert timeline["segments"][1]["start"] == 10.0

