package main

import (
	"os"

	"github.com/gofiber/fiber/v2"
	trinsic_api "github.com/trinsic-id/sdk-go-api/v3"
)

func HostedRoutes(app *fiber.App, api *trinsic_api.APIClient) {
	app.Get("/hosted", func(c *fiber.Ctx) error {
		return c.Redirect("/hosted.html")
	})

	app.Post("/create-hosted-session/:provider", func(c *fiber.Ctx) error {
		provider := c.Params("provider")
		redirectUrl := c.Query("redirectUrl")
		verificationProfileId := os.Getenv("TRINSIC_VERIFICATION_PROFILE_ID")
		// Create request with provider and nullable redirectUrl
		request := trinsic_api.CreateHostedProviderSessionRequest{
			RedirectUrl:                          redirectUrl,
			Provider:                             provider,
			VerificationProfileId:                verificationProfileId,
			EnableRedirectBackwardsCompatibility: false,
		}

		req := api.SessionsAPI.CreateHostedProviderSession(c.Context()).CreateHostedProviderSessionRequest(request)
		data, response, err := req.Execute()

		if err != nil {
			return upstreamError(response, err)
		}

		return c.JSON(data)
	})
}
