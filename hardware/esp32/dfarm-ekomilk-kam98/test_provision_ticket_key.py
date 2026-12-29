import io
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

import provision_ticket_key as ptk


TEST_KEY_HEX = "0123456789ABCDEF" * 4
TEST_KEY_ID = ptk.derive_ticket_key_id(TEST_KEY_HEX)
TEST_ORG = "11111111-1111-4111-8111-111111111111"
TEST_CTR = "22222222-2222-4222-8222-222222222222"
TEST_DEVICE = "DFARM-ESP32-AABBCCDDEEFF"


class ProvisionTicketKeyTests(unittest.TestCase):
    def test_validates_inputs_and_derives_key_id(self):
        key, kid, org, ctr = ptk.validate_provisioning_inputs(
            TEST_KEY_HEX.lower(), TEST_KEY_ID.lower(), TEST_ORG, TEST_CTR
        )
        self.assertEqual(key, TEST_KEY_HEX)
        self.assertEqual(kid, TEST_KEY_ID)
        self.assertEqual(org, TEST_ORG)
        self.assertEqual(ctr, TEST_CTR)

    def test_rejects_bad_key_zero_key_and_key_id_mismatch(self):
        with self.assertRaises(ValueError):
            ptk.validate_provisioning_inputs("00" * 32, "66687AAD", TEST_ORG, TEST_CTR)
        with self.assertRaises(ValueError):
            ptk.validate_provisioning_inputs("ABCD", "12345678", TEST_ORG, TEST_CTR)
        with self.assertRaises(ValueError):
            ptk.validate_provisioning_inputs(TEST_KEY_HEX, "DEADBEEF", TEST_ORG, TEST_CTR)
        with self.assertRaises(ValueError):
            ptk.validate_provisioning_inputs(TEST_KEY_HEX, TEST_KEY_ID, "not-a-uuid", TEST_CTR)

    def test_forbids_cli_key_argument(self):
        stderr = io.StringIO()
        with redirect_stderr(stderr):
            rc = ptk.main(["--key", TEST_KEY_HEX, "--key-id", TEST_KEY_ID])
        self.assertEqual(rc, 2)
        self.assertNotIn(TEST_KEY_HEX, stderr.getvalue())

    def test_dry_run_never_prints_secret(self):
        stdout = io.StringIO()
        stderr = io.StringIO()
        with patch("sys.stdin", io.StringIO(TEST_KEY_HEX + "\n")):
            with redirect_stdout(stdout), redirect_stderr(stderr):
                rc = ptk.main([
                    "--dry-run",
                    "--mode", "set",
                    "--key-stdin",
                    "--key-id", TEST_KEY_ID,
                    "--org", TEST_ORG,
                    "--ctr", TEST_CTR,
                ])
        self.assertEqual(rc, 0)
        self.assertIn(f"keyId={TEST_KEY_ID}", stdout.getvalue())
        self.assertNotIn(TEST_KEY_HEX, stdout.getvalue())
        self.assertNotIn(TEST_KEY_HEX, stderr.getvalue())

    def test_serial_exchange_set_refuses_overwrite_and_supports_rotate_and_verify(self):
        sent = []
        responses = iter([
            f"PROV_READY|{TEST_DEVICE}|NONE|0|0",
            f"PROV_OK|{TEST_DEVICE}|{TEST_KEY_ID}|{TEST_ORG}|{TEST_CTR}",
        ])
        res = ptk.run_serial_exchange(
            send_fn=sent.append,
            recv_line_fn=lambda: next(responses),
            mode="set",
            expected_device_id=TEST_DEVICE,
            key_hex=TEST_KEY_HEX,
            key_id=TEST_KEY_ID,
            org_id=TEST_ORG,
            center_id=TEST_CTR,
        )
        self.assertEqual(res["status"], "PROVISIONED")
        self.assertEqual(sent[0], "PROV_INFO\n")
        self.assertTrue(sent[1].startswith("PROV_SET|"))

        # Existing key blocks accidental set overwrite
        responses2 = iter([f"PROV_READY|{TEST_DEVICE}|{TEST_KEY_ID}|1|1"])
        with self.assertRaisesRegex(RuntimeError, "ALREADY_PROVISIONED"):
            ptk.run_serial_exchange(
                send_fn=lambda _s: None,
                recv_line_fn=lambda: next(responses2),
                mode="set",
                key_hex=TEST_KEY_HEX,
                key_id=TEST_KEY_ID,
                org_id=TEST_ORG,
                center_id=TEST_CTR,
            )

        # Device ID mismatch rejected
        responses3 = iter([f"PROV_READY|DFARM-ESP32-OTHER|NONE|0|0"])
        with self.assertRaisesRegex(RuntimeError, "DEVICE_ID_MISMATCH"):
            ptk.run_serial_exchange(
                send_fn=lambda _s: None,
                recv_line_fn=lambda: next(responses3),
                mode="set",
                expected_device_id=TEST_DEVICE,
                key_hex=TEST_KEY_HEX,
                key_id=TEST_KEY_ID,
                org_id=TEST_ORG,
                center_id=TEST_CTR,
            )

        # Verify catches keyId mismatch
        responses4 = iter([
            f"PROV_READY|{TEST_DEVICE}|CAFEBABE|1|1",
            f"PROV_VERIFIED|{TEST_DEVICE}|CAFEBABE|{TEST_ORG}|{TEST_CTR}",
        ])
        with self.assertRaisesRegex(RuntimeError, "KEY_ID_MISMATCH"):
            ptk.run_serial_exchange(
                send_fn=lambda _s: None,
                recv_line_fn=lambda: next(responses4),
                mode="verify",
                key_id=TEST_KEY_ID,
            )


if __name__ == "__main__":
    unittest.main()
