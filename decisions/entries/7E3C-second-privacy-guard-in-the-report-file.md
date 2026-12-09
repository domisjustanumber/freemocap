# 7E3C — A second privacy guard in the report file

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#report-file-and-privacy](../../current-work-plans/02-pipeline/certification.md#report-file-and-privacy),
2026-12-09 (owner approved the absorb; PR: pending). It was accepted on 2026-12-04 (owner, 2026-12-04).

## Decision

1. **Refuse, do not rewrite.** `build_report_file` in `freemocap/system/certify/report_file.py` refuses the file
   when a key or a string value of a module report holds one of these:
   - the user name or the host name of this system. The names are the names that the note scrub reads, and also
     the first label of a dotted host name. The match ignores case. A name of 5 characters or more matches also
     inside a longer word. A shorter name matches only as a whole word, as in the note scrub. A generic name
     (`NOT_PRIVATE_NAMES`, for example `localhost`, `user`, `test`, `ubuntu`) never matches.
   - a Windows device instance id with its instance part (`USB\VID_xxxx&PID_xxxx\...`, `PCI\VEN_...\...`).
   - a device location path (`PCIROOT(`, `USBROOT(`, `ACPI(`).
   - a home folder path in any case (`/home/`, `/users/`, `/root/`, for example `/mnt/c/users/<name>`).
     Privacy rule 1 already refuses each drive path, also `c:\users\<name>`.
   - an IPv4 address: four parts alone, not in a longer dotted run, with a first part of 10 or more, and not in the
     value of a key that holds `version`.

   The builder never changes the report of another package
   ([ADR-8BP8](8BP8-report-file-and-format-1-10-0.md) item 2).
2. **Refusal.** The code is `private-data`. The detail is one sentence for the person. It names the report (the
   package), the place (for example `summary[2].name`) and the kind. It never quotes the value. The dialog shows
   "Could not build the report: " and the sentence. The issue form uses the same file, so it is not offered.
3. **Second guard.** The skellycertify relay and the spec of skellycertify do not enforce these rules. The 11-step
   camera name filter of skellycam (`specs/certify.md` section 9.4) is not built. The guard of freemocap is a second
   guard. It does not replace the filter of skellycam or the privacy rules of the spec.

## Reason

- Tests of 2026-12-04 showed that these values went to a public issue unchanged inside a module value.
- The camera name comes from the OS. It can hold the name of a person, a user or a host inside a longer word.
- A version string and a VID-PID model id must not refuse a real report. A four-part version with a first part
  less than 10 (`1.10.0.1`, `6.8.0.45`) or under a `version` key (for example a four-part TensorRT version) is not
  an address here.
- A short or generic name inside a longer word gives false refusals (`ann` in `Planner`, `ubuntu` in an OS label).

## Consequences

- A report that holds such a value cannot be handed in until it is gone. No UI action removes one report.
- A bare serial under a key that rule 2 does not list, a hash, `/dev/video0` and `/Volumes/<disk>` still pass.

## Evidence

- `test_private_data_in_a_skellycam_report_refuses_the_file_or_passes_through_unchanged` and
  `test_the_name_guard_takes_short_names_as_whole_words_and_skips_generic_names` in
  `freemocap/tests/test_certify_report_file.py`.
- The stored freemocap, skellycam and skellytracker quick and full reports of the lab system passed the guard on
  2026-12-04, with the real names of that system.
